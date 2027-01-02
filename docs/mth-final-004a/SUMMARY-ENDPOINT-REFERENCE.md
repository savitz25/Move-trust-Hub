# MTH-FINAL-004A: summary endpoint reference (Move) and instructions for the other five hubs

Move is the reference implementation of `POST /api/specialist-identity/summary`, following the Ask contract `mth-network-summary/1` (Ask `docs/mth-final-003/SUMMARY-CONTRACT.md`, PR #309).

The endpoint is off by default. Nothing is activated by this change, and Ask still marks every hub as not ready (`SUMMARY_ENDPOINT_READY`).

## Move files

| File | Role |
|---|---|
| `lib/save-my-move/network-summary.ts` | Pure module that imports only `node:crypto`. It holds the flag, verification, link rule, execution order, count queries, rate limiter and request handling. |
| `lib/save-my-move/network-summary-admin.ts` | `server-only` production ports. It performs reads, plus the existing `consumed_assertions` insert reused from `productionRevocationPorts()`. |
| `app/api/specialist-identity/summary/route.ts` | A thin Node route that answers POST only, with `Cache-Control: no-store, private`. |
| `lib/save-my-move/network-summary.test.mts` | Tests using synthetic keys and accounts, with no database. |
| `.github/workflows/network-summary.yml` | Runs the tests and the existing revoke and continuation suites. |

No existing file is changed. No table, RPC, migration, environment value or flag is added or set.

## Switches

- `MOVE_NETWORK_SUMMARY_ENABLED` must be exactly `"true"`, and `MTH_SPECIALIST_IDENTITY_VERIFY_KEY` (the existing Ask public key) must be present. Otherwise the route answers 404 before it reads the body.
- Ask calls the endpoint only after `SUMMARY_ENDPOINT_READY.move` becomes `true` in a reviewed Ask change, with a Founder GO.

## Verification (exact)

1. **Body.** It must be JSON, at most 4096 bytes, with exactly two keys: `assertion` and `signature`. A continue or revoke body also carries `nonceCookie`, so it is rejected with 400.
2. **Signature.** Strict base64, 64 bytes, Ed25519, checked against the existing Ask SPKI key.
3. **Claims.** The claim set and key order must match byte for byte what Ask serializes: `aud, contract, exp, iat, iss, jti, keyId, purpose, sub`.
   - Any extra key is rejected. Continue and revoke claims carry `email`, `emailVerified`, `nonceHash`, `centralExp` and `unlink`, so they fail this check.
   - `contract` and `keyId` must both be `mth-specialist-identity/1`.
   - `sub` and `jti` must be 1 to 200 characters, with no `@` and no surrounding spaces.
4. **Purpose.** Exactly `move.summary:read`. `move.workspace:continue`, `move.session:revoke` and another hub's summary purpose are all refused.
5. **Issuer and audience.** `iss` must be exactly `https://www.asktrusthub.com`, and `aud` exactly `https://www.movetrusthub.com`.
6. **Time.**
   - Lifetime: `exp - iat` must be greater than 0 and at most 30 s.
   - `iat` may be at most 5 s in the future.
   - The assertion is refused once `now` is more than 5 s past `exp`.
7. **Opposite direction.** The existing revoke and continue verifiers refuse a summary assertion, because their purpose, key set and `nonceCookie` checks don't match. A test covers this.

## Execution order

1. **Rate limit**, in memory per instance, like Move's client-errors route: 30 requests a minute per `sub`, and 1200 a minute per IP. Ask calls from shared server egress, so the IP limit is deliberately wide.
2. **Resolve the link.** The link is active only when all of these hold:
   - a `consumer_identity_links` row exists for this exact `ask_sub`;
   - `revoked_at` is null;
   - `method` is `verified_ownership` or `new_specialist_account`;
   - the Move auth user still exists;
   - the subject has no identity tombstone.

   Otherwise the endpoint returns `not_linked` with no replay write and no counts. A missing link never provisions an account, unlike continuation. A read error returns 503.
3. **Consume the `jti` once**, with the existing `productionRevocationPorts().consumeAssertion`. This is a tombstone check, then an insert into `consumed_assertions`, where the primary key on `jti` returns `23505`, mapped to `replay`. Replay returns 403. A store error returns 503, and no counts are read.
4. **Count.** The six exact head counts use the same tables and filters as `getMoveAccountActivity`, scoped by `.eq('user_id', <linked move_user_id>)` through the service client.
   - A test reads `actions/save-my-move.ts` and asserts the query chains match exactly.
   - Each count has its own 1.5 s timeout. An error, timeout, negative or non-integer value becomes `null` for that metric only.
5. **Answer.** `{contract:"mth-network-summary/1", hub:"move", status:"ok", metrics:{plans, inventories, movers, comparisons, reports, notes}}`.
   - No user id, subject, email, row, name or note text is ever returned.
   - Every response carries `Cache-Control: no-store, private`.

Link resolution comes before the replay write on purpose. Move's identity schema draft ties `consumed_assertions.ask_sub` to a link row. An unlinked subject therefore cannot be recorded, and a replayed `not_linked` answer reveals nothing new within its 30-second lifetime.

## Dependency to confirm before activation (read-only, by the database owner)

Atomic replay protection depends on a **primary key or unique constraint on `consumed_assertions.jti`** in the hosted Move database.
- The table is already used by production revoke and continuation. Its DDL in this repository appears only in `supabase/drafts/mth-unified-move-007-identity-rls-v2-NOT-APPLIED.sql` (`consumed_assertions_pkey PRIMARY KEY (jti)`).
- This change runs no SQL. A catalog check on the hosted project must confirm that constraint before the flag is turned on.
- If the constraint is absent, the endpoint stays off. The fix belongs to the identity schema owner, not to this endpoint.

## Instructions for the other five hubs

Each hub already has the same building blocks:
- `specialist-revocation.ts` and `specialist-revocation-admin.ts`, with `productionRevocationPorts().consumeAssertion`, which inserts into `consumed_assertions` and treats `23505` as replay;
- `consumer_identity_links` and the tombstone tables;
- `tombstoneConsumeDecision`;
- `MTH_SPECIALIST_IDENTITY_VERIFY_KEY`;
- an `account-activity.ts` counter.

For each hub, in its own repository and its own PR:

1. Copy `lib/save-my-move/network-summary.ts` into the hub's linking folder. Then:
   - Replace the constants: flag `<HUB>_NETWORK_SUMMARY_ENABLED`; audience `https://www.<hub>trusthub.com`; purpose `<hub>.summary:read`; `hub: "<hub>"`.
   - Replace `MOVE_SUMMARY_METRIC_IDS` with the Ask registry ids for that hub (below).
   - Keep the verification, time limits, order, rate limiter and response shape unchanged.
   - Rename `moveUserId` to the hub's user id.
2. Copy the admin ports file:
   - the link select uses the hub's column (below);
   - `consumeAssertion` delegates to that hub's `productionRevocationPorts().consumeAssertion`;
   - `countForMoveUser` becomes the hub's counter (below).
3. Copy the route and the test file. Keep every test: default off; wrong identity; tampered `sub`; foreign key; wrong audience, issuer and purpose; continue and revoke refused both ways; expiry; replay and a concurrent replay; replay store down; unlinked; revoked; the link rule; partial count failure; request shape; rate limit; wiring. Replace the count-parity test with one that asserts the summary calls the hub's existing counter.
4. Add a CI workflow that runs the new test file and the hub's existing revoke and continuation tests. Avoid the shared `package.json` when another open PR edits it.
5. Confirm the `consumed_assertions.jti` constraint (see the dependency section above).
6. Ship with the flag off. Activation means:
   - the hub flag is set in production;
   - Ask flips `SUMMARY_ENDPOINT_READY.<hub>`;
   - a Founder GO is given.

| Hub | Repository | Link user column | Ask metric ids | Counter to reuse |
|---|---|---|---|---|
| Insurance | savitz25/Insurance-trust-hub | from `lib/my-insurance/linking/specialist-revocation-admin.ts` readLink | providers, baskets, calculators, comparisons, sessions, wallets, reviews | The seven exact head counts in `actions/account.ts` `getInsuranceAccountCountsAction`. Rewrite them owner-scoped by the linked user id through the service client, as Move does, and add a source-parity test. |
| Contractor | savitz25/contractor-trust-hub | from `lib/my-contractor/linking/specialist-revocation-admin.ts` readLink | saved, projects, watches, analyses, passports | Load the account workspace by the linked user id and pass it to `countsFromWorkspace` (`lib/my-contractor/account-activity.ts`) for saved and projects. Add array-length counts for `projectsStore.watches`, `projectsStore.analyses` and `passports`; these are `needs_count` in the matrix. |
| Lender | savitz25/Lender-Trust-Hub | `lender_user_id` | plans, lenders, loanEstimates, comparisons | Load the `my_lending_workspaces` row by the linked user id, then `countsFromWorkspace` (`lib/my-lending/account-activity.ts`). |
| Investor | savitz25/investor-trust-hub | `investor_user_id` | savedFirms | Load the workspace row by the linked user id, then `countsFromWorkspace` (`apps/web/src/lib/my-investor/account-activity.ts`). |
| Senior | savitz25/care-trust-hub | `senior_user_id` | shortlist, workspace, notes | Load the workspace row by the linked user id, then `countsFromWorkspace` (`apps/web/src/lib/my-senior/account-activity.ts`). `notes` is a count only: never read note text or care fields into the response. |

For hubs whose counts come from a workspace payload, a workspace read failure makes every metric `null` and still returns status `ok`. For a missing workspace row with an active link, return whatever that hub's own My page shows for the same case. Check this per hub; it is not assumed here.
