# MOVE-DATA-WRITE-INTEGRITY-002: FMCSA writer safety

Owner: C7. Nothing here has been deployed or applied.

## What a refresh writes now

| Lookup result | Facts | `fmcsa_last_checked` | Attempt record | Next scheduled try |
|---|---|---|---|---|
| Record for this USDOT, authority and out-of-service observed | saved | moves | cleared | normal rotation |
| Record for this USDOT, authority or out-of-service unknown | known ones saved, unknown ones left as stored | does not move | `incomplete` | 1, 3, 7, then 30 days |
| FMCSA did not answer, or answered with an error | kept | does not move | `failed` | 1, 3, 7, then 30 days |
| USDOT inactive, not found, missing, or the record names another USDOT | kept | does not move | `review_hold` | 30 days |

The attempt record is `fmcsa_raw._fmcsaRefreshAttempt`, so no schema change is needed. A review
hold does not hide or delete a company. If the stored FMCSA record belonged to a different USDOT,
unknown facts are cleared instead of kept.

Authority is true only with `allowedToOperate = Y` and an active common, contract, or broker code.
An active broker code alone, on a record FMCSA types as CARRIER, is unknown. Out of service is
false only when the carrier record is clean and the order list was received, readable, and empty.
A dated order beside `allowedToOperate = Y` is unknown, because the list does not say whether the
order was rescinded.

## Paths

| Path | Code | Covered by this change | Covered by the pause |
|---|---|---|---|
| Daily and Sunday cron, GitHub Action, admin bulk refresh | `runner.ts` | yes | yes |
| Admin per-company button, owner portal sync | `single-company.ts` | yes | no |
| `run-fmcsa-refresh.ts` | `runner.ts` | yes | no |
| `refresh-fmcsa-batch.ts`, `refresh-all-fmcsa-entity-types.ts`, `fmcsa-inactive-dot-cleanup.ts` | `batch-runner.ts` | yes | no |
| `fmcsa-authority-cleanup.ts`, `remove-unverified-fmcsa-companies.ts` | direct deletes | `--confirm` now refuses | no |
| Approval and local publish | `approve.ts`, `publish-local-direct.ts` | no, waits for #311 and #312 | no |

## Database dependencies

| Column | Default in migrations | Publish function | Readers when NULL |
|---|---|---|---|
| `fmcsa_shipments` | 0 | 1000 | Read as 0. Directory complaint-rate order puts it last |
| `fmcsa_complaints`, `complaints_last_12m` | 0 | 0 | `companies.ts:399,405` read 0; labels use the complaint evidence in `fmcsa_raw` |
| `out_of_service` | false | false | Directory filters accept NULL. `companies.ts:404`, `admin-companies.ts:118`, `profile-facts-copy.ts:238` turn NULL into false |
| `authority_active` | none | NULL kept | Filters accept NULL |
| `years_in_business`, `avg_price_per_move`, `price_range` | none | 0, 0, `$$` | #312 owns the publishing side |
| `reputation_score` | 0 | 0 | **Not proposed.** `ORDER BY reputation_score DESC` puts NULL first in PostgreSQL (`lib/data.ts:21`, `companies.ts:484`, admin dashboard) |
| `is_verified` | false | false | **Not proposed.** A workflow flag, read by a view and set by migration 20260726120000 |

No migration in this repository makes these columns NOT NULL. The live catalog has not been read.

### Proposal (not applied)

- `supabase/drafts/mth-fmcsa-unknown-values-002-NOT-APPLIED.sql`
  SHA-256 `0dbbebe3455642099a92d081c51d4eb3f3490633daa08c1e7a2b49437ab01a70`
- `supabase/drafts/ROLLBACK-mth-fmcsa-unknown-values-002-NOT-APPLIED.sql`
  SHA-256 `b359a543d00f8739ad40296950728ee500d62686afbc7313f7eeba470b9bdb62`

It drops five defaults and stops the publish function inventing values. It changes no existing row.
It aborts if a target column is NOT NULL or the installed function differs from the migration.
Apply only after #311 and #312 are integrated and the readers above show NULL out-of-service as
unknown. Until callers stop sending 1000, 0, and false, the function change has no effect on them.

Tested on a disposable local PostgreSQL 16 with a table built from `supabase/schema.sql`: apply,
unknown and known publishes, refused second apply, exact rollback, and the NOT NULL stop. Not tested
on the production version.

### Read-only checks for the infra operator

```sql
SELECT column_name, is_nullable, column_default FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'companies'
   AND column_name IN ('fmcsa_shipments','fmcsa_complaints','complaints_last_12m','complaints_last_36m',
       'out_of_service','authority_active','reputation_score','is_verified','years_in_business',
       'avg_price_per_move','price_range');
SELECT md5(regexp_replace(prosrc, '\s+', '', 'g')) AS body FROM pg_proc
 WHERE oid = to_regprocedure('public.mth_publish_directory_company(jsonb)');
```

Expected body: `d6af9f754d7be1c2f0a9b88b3f0b3638`.

## Rollout

1. Independent review of this change.
2. If it will not be live before the next 06:00 UTC run, the Founder may approve the pause PR.
3. Integrate and deploy. If the pause was deployed, this change must be integrated with the pause
   still on, then the pause is lifted in its own commit.
4. With approval, one canary of 5 companies. Check: no row deleted, `fmcsa_shipments` and
   `reputation_score` unchanged, failed rows keep their old check date.
5. Stop if most canary rows are `incomplete` with `out_of_service_list_unrecognized` (FMCSA's list
   has a shape we have not captured), or if selection errors on the retry filter. The filter ran
   as SQL locally but not through PostgREST. An error there ends the run before any company write.
6. Return to the normal schedule and compare `incomplete_evidence` and `held_for_review` in
   `fmcsa_refresh_runs.metadata` over the first week.

Rollback is a code revert. The old code ignores the attempt key.
