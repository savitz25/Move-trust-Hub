/**
 * MTH-FINAL-004A Move summary endpoint. Synthetic keys and accounts only.
 * No database, network or hosted service is used.
 */
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  COUNT_TIMEOUT_MS,
  MAX_SUMMARY_REQUEST_BYTES,
  MOVE_COUNT_QUERIES,
  MOVE_SUMMARY_METRIC_IDS,
  NO_STORE_HEADERS,
  countMoveAccount,
  createSummaryRateLimiter,
  executeSummary,
  handleSummaryRequest,
  resolveActiveMoveLink,
  verifySummaryRequest,
  type CountClient,
  type LinkReader,
  type SummaryPorts,
} from "./network-summary.ts";
import { productionRevokeVerifier } from "./specialist-revocation.ts";
import { redeemProductionSpecialistAssertion, type ProductionConsumePorts } from "./specialist-identity-production.ts";

const ask = generateKeyPairSync("ed25519");
const other = generateKeyPairSync("ed25519");
const ASK_SPKI = ask.publicKey.export({ format: "der", type: "spki" }).toString("base64");
const NOW = 1_800_000_000_000;
const SUB_A = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const SUB_B = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";
const SUB_UNLINKED = "cccccccc-3333-4333-8333-cccccccccccc";
const SUB_REVOKED = "dddddddd-4444-4444-8444-dddddddddddd";
const MOVE_X = "10000000-0000-4000-8000-000000000001";
const MOVE_Y = "20000000-0000-4000-8000-000000000002";

const ENV_ON = { MOVE_NETWORK_SUMMARY_ENABLED: "true", MTH_SPECIALIST_IDENTITY_VERIFY_KEY: ASK_SPKI };

/** Byte-for-byte what Ask summaryAssertionClaims + JSON.stringify produce (Ask PR #309). */
function summaryClaims(overrides: Record<string, unknown> = {}) {
  return {
    aud: "https://www.movetrusthub.com",
    contract: "mth-specialist-identity/1",
    exp: NOW + 30_000,
    iat: NOW,
    iss: "https://www.asktrusthub.com",
    jti: randomUUID(),
    keyId: "mth-specialist-identity/1",
    purpose: "move.summary:read",
    sub: SUB_A,
    ...overrides,
  };
}

function signed(claims: Record<string, unknown>, key = ask.privateKey) {
  const assertion = JSON.stringify(claims);
  return { assertion, signature: sign(null, Buffer.from(assertion), key).toString("base64") };
}

type Store = { links: Map<string, { moveUserId: string; revoked: boolean }>; consumed: Set<string>; counts: Map<string, Record<string, number | null>>; calls: string[] };

function memoryPorts(store: Store): SummaryPorts {
  return {
    async resolveLink(askSub) {
      store.calls.push(`link:${askSub}`);
      const link = store.links.get(askSub);
      return link && !link.revoked ? { status: "active", moveUserId: link.moveUserId } : { status: "not_linked" };
    },
    async consumeAssertion({ jti }) {
      store.calls.push(`consume:${jti}`);
      // Check-and-insert in one synchronous step, like a primary-key insert.
      if (store.consumed.has(jti)) return "replay";
      store.consumed.add(jti);
      return "new";
    },
    async countForMoveUser(moveUserId) {
      store.calls.push(`count:${moveUserId}`);
      return store.counts.get(moveUserId) ?? {};
    },
  };
}

function freshStore(): Store {
  return {
    links: new Map([
      [SUB_A, { moveUserId: MOVE_X, revoked: false }],
      [SUB_B, { moveUserId: MOVE_Y, revoked: false }],
      [SUB_REVOKED, { moveUserId: MOVE_Y, revoked: true }],
    ]),
    consumed: new Set(),
    counts: new Map([
      [MOVE_X, { plans: 2, inventories: 3, movers: 5, comparisons: 1, reports: 1, notes: 4 }],
      [MOVE_Y, { plans: 9, inventories: 9, movers: 9, comparisons: 9, reports: 9, notes: 9 }],
    ]),
    calls: [],
  };
}

async function request(body: unknown, opts: { env?: Record<string, string | undefined>; store?: Store; now?: number; contentType?: string; limiter?: ReturnType<typeof createSummaryRateLimiter>; read?: () => Promise<string> } = {}) {
  const store = opts.store ?? freshStore();
  let bodyRead = false;
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const result = await handleSummaryRequest({
    env: opts.env ?? ENV_ON,
    contentType: opts.contentType ?? "application/json",
    contentLength: String(Buffer.byteLength(text)),
    readBody: opts.read ?? (async () => {
      bodyRead = true;
      return text;
    }),
    ip: "203.0.113.10",
    nowMs: opts.now ?? NOW + 1_000,
    ports: async () => memoryPorts(store),
    rateLimit: opts.limiter ?? createSummaryRateLimiter(),
  });
  return { ...result, store, bodyRead };
}

test("flag is default off: 404 before the body is read, and no port is created", async () => {
  for (const env of [{}, { MTH_SPECIALIST_IDENTITY_VERIFY_KEY: ASK_SPKI }, { MOVE_NETWORK_SUMMARY_ENABLED: "1", MTH_SPECIALIST_IDENTITY_VERIFY_KEY: ASK_SPKI }, { MOVE_NETWORK_SUMMARY_ENABLED: "true" }]) {
    const result = await request(signed(summaryClaims()), { env });
    assert.equal(result.status, 404);
    assert.equal(result.bodyRead, false);
    assert.deepEqual(result.store.calls, []);
  }
});

test("a valid summary assertion returns counts only for the linked Move account, in the contract shape", async () => {
  const result = await request(signed(summaryClaims()));
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    contract: "mth-network-summary/1",
    hub: "move",
    status: "ok",
    metrics: { plans: 2, inventories: 3, movers: 5, comparisons: 1, reports: 1, notes: 4 },
  });
  assert.deepEqual(Object.keys(result.body), ["contract", "hub", "status", "metrics"]);
  assert.deepEqual(Object.keys(result.body.metrics as object), [...MOVE_SUMMARY_METRIC_IDS]);
  const text = JSON.stringify(result.body);
  assert.ok(!text.includes(MOVE_X) && !text.includes(SUB_A) && !text.includes("@"));
  assert.ok(Buffer.byteLength(text) < 4096);
  assert.deepEqual(result.store.calls.map((call) => call.split(":")[0]), ["link", "consume", "count"]);
  assert.ok(result.store.calls.includes(`count:${MOVE_X}`));
});

test("wrong identity: each subject gets only its own link's counts; a tampered sub or foreign key is rejected", async () => {
  const store = freshStore();
  const a = await request(signed(summaryClaims({ sub: SUB_A })), { store });
  const b = await request(signed(summaryClaims({ sub: SUB_B })), { store });
  assert.equal((a.body.metrics as Record<string, number>).plans, 2);
  assert.equal((b.body.metrics as Record<string, number>).plans, 9);
  assert.deepEqual(store.calls.filter((c) => c.startsWith("count:")), [`count:${MOVE_X}`, `count:${MOVE_Y}`]);

  const original = signed(summaryClaims({ sub: SUB_A }));
  const tampered = { assertion: original.assertion.replace(SUB_A, SUB_B), signature: original.signature };
  const t = await request(tampered);
  assert.equal(t.status, 403);
  assert.equal(t.body.reason, "signature_rejected");
  assert.deepEqual(t.store.calls, []);

  const foreign = await request(signed(summaryClaims(), other.privateKey));
  assert.equal(foreign.status, 403);
  assert.equal(foreign.body.reason, "signature_rejected");

  for (const [claims, reason] of [
    [summaryClaims({ aud: "https://www.lendertrusthub.com" }), "audience_rejected"],
    [summaryClaims({ aud: "https://movetrusthub.com" }), "audience_rejected"],
    [summaryClaims({ iss: "https://www.movetrusthub.com" }), "issuer_rejected"],
    [summaryClaims({ purpose: "lender.summary:read" }), "purpose_rejected"],
    [summaryClaims({ sub: "person@example.test" }), "claims_rejected"],
    [summaryClaims({ keyId: "mth-specialist-identity/2" }), "claims_rejected"],
  ] as const) {
    const result = await request(signed(claims));
    assert.equal(result.status, 403, reason);
    assert.equal(result.body.reason, reason);
    assert.deepEqual(result.store.calls, []);
  }
});

test("expiration: past exp, lifetime over 30 s, and future iat are rejected", async () => {
  const expired = await request(signed(summaryClaims()), { now: NOW + 30_000 + 5_001 });
  assert.equal(expired.body.reason, "expired");
  const long = await request(signed(summaryClaims({ exp: NOW + 30_001 })));
  assert.equal(long.body.reason, "claims_rejected");
  const future = await request(signed(summaryClaims({ iat: NOW + 60_000, exp: NOW + 70_000 })));
  assert.equal(future.body.reason, "claims_rejected");
  const zero = await request(signed(summaryClaims({ exp: NOW })));
  assert.equal(zero.body.reason, "claims_rejected");
  const edge = await request(signed(summaryClaims()), { now: NOW + 30_000 + 5_000 });
  assert.equal(edge.status, 200);
});

test("never accepts a continue or revoke assertion as a summary assertion", async () => {
  const nonceCookie = "synthetic-nonce";
  const continueClaims = {
    aud: "https://www.movetrusthub.com", centralExp: NOW + 3_600_000, contract: "mth-specialist-identity/1",
    email: "synthetic@example.test", emailVerified: true, exp: NOW + 60_000, iat: NOW, iss: "https://www.asktrusthub.com",
    jti: randomUUID(), keyId: "mth-specialist-identity/1", nonceHash: createHash("sha256").update(nonceCookie).digest("hex"),
    purpose: "move.workspace:continue", sub: SUB_A, unlink: false,
  };
  const revokeClaims = { ...continueClaims, purpose: "move.session:revoke" } as Record<string, unknown>;
  delete revokeClaims.iss;
  for (const claims of [continueClaims, revokeClaims]) {
    const body = signed(claims);
    const bare = await request(body);
    assert.equal(bare.status, 403);
    assert.equal(bare.body.reason, "claims_rejected");
    const withNonce = await request({ ...body, nonceCookie });
    assert.equal(withNonce.status, 400);
    assert.deepEqual(withNonce.store.calls, []);
  }
  // Summary claims with a continue purpose, exact summary key set: still refused.
  const relabeled = await request(signed(summaryClaims({ purpose: "move.workspace:continue" })));
  assert.equal(relabeled.body.reason, "purpose_rejected");
  // Extra claim keys are refused even with the summary purpose.
  const extra = await request(signed({ ...summaryClaims(), email: "synthetic@example.test" }));
  assert.equal(extra.body.reason, "claims_rejected");
});

test("vice versa: the existing Move revoke and continue verifiers refuse a summary assertion", async () => {
  const body = { ...signed(summaryClaims()), nonceCookie: "synthetic-nonce" };
  const revoke = productionRevokeVerifier({ MTH_SPECIALIST_IDENTITY_VERIFY_KEY: ASK_SPKI }, NOW + 1_000);
  assert.ok(revoke);
  const revoked = await revoke(body);
  assert.equal(revoked.ok, false);

  const touched: string[] = [];
  const ports: ProductionConsumePorts = {
    tombstoneDecision: async () => { touched.push("tombstone"); return "clear"; },
    linkRevocation: async () => { touched.push("link"); return "clear"; },
    matchingMoveAccount: async () => { touched.push("match"); return "absent"; },
    provisionFirstAccount: async () => { touched.push("provision"); return "ready"; },
    consumeJti: async () => { touched.push("consume"); return "new"; },
  };
  const redeemed = await redeemProductionSpecialistAssertion(
    body,
    { MY_TRUSTHUB_SPECIALIST_HANDOFF_ENABLED: "true", MTH_SPECIALIST_IDENTITY_VERIFY_KEY: ASK_SPKI },
    ports,
    NOW + 1_000,
  );
  assert.notEqual(redeemed.status, 200);
  assert.deepEqual(touched, []);
});

test("replay: the same assertion is answered once, including two concurrent requests", async () => {
  const store = freshStore();
  const body = signed(summaryClaims());
  const first = await request(body, { store });
  const second = await request(body, { store });
  assert.equal(first.status, 200);
  assert.equal(second.status, 403);
  assert.equal(second.body.reason, "replayed");
  assert.equal(store.calls.filter((c) => c.startsWith("count:")).length, 1);

  const race = freshStore();
  const body2 = signed(summaryClaims());
  const results = await Promise.all([request(body2, { store: race }), request(body2, { store: race })]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 403]);
  assert.equal(race.calls.filter((c) => c.startsWith("count:")).length, 1);
});

test("a replay store failure is unavailable, never counts", async () => {
  const store = freshStore();
  const ports = { ...memoryPorts(store), consumeAssertion: async () => { throw new Error("store down"); } };
  const verified = verifySummaryRequest(signed(summaryClaims()), ASK_SPKI, NOW + 1_000);
  assert.ok(verified.ok);
  const result = await executeSummary(verified.command, ports);
  assert.equal(result.status, 503);
  assert.deepEqual(result.body, { ok: false, reason: "unavailable" });
  assert.ok(!store.calls.some((c) => c.startsWith("count:")));
});

test("unlinked and revoked users get not_linked with no counts and no replay write", async () => {
  for (const sub of [SUB_UNLINKED, SUB_REVOKED]) {
    const result = await request(signed(summaryClaims({ sub })));
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { contract: "mth-network-summary/1", hub: "move", status: "not_linked" });
    assert.deepEqual(result.store.calls, [`link:${sub}`]);
  }
});

function reader(overrides: Partial<Record<string, unknown>> = {}, user: "found" | "missing" = "found", tomb: "clear" | "replay" | "absent" | "error" = "clear"): LinkReader {
  const row = { ask_sub: SUB_A, move_user_id: MOVE_X, method: "verified_ownership", revoked_at: null, ...overrides };
  return {
    subjectTombstone: async () => tomb,
    readLinkRow: async () => row,
    moveUserExists: async () => user,
  };
}

test("link rule: active only for an exact, unrevoked, known-method link to an existing Move user with no tombstone", async () => {
  assert.deepEqual(await resolveActiveMoveLink(SUB_A, reader()), { status: "active", moveUserId: MOVE_X });
  assert.deepEqual(await resolveActiveMoveLink(SUB_A, reader({ method: "new_specialist_account" })), { status: "active", moveUserId: MOVE_X });
  assert.deepEqual(await resolveActiveMoveLink(SUB_A, reader({}, "found", "absent")), { status: "active", moveUserId: MOVE_X });
  assert.deepEqual(await resolveActiveMoveLink(SUB_A, reader({ revoked_at: "2026-12-01T00:00:00Z" })), { status: "not_linked" });
  assert.deepEqual(await resolveActiveMoveLink(SUB_A, reader({ ask_sub: SUB_B })), { status: "not_linked" });
  assert.deepEqual(await resolveActiveMoveLink(SUB_A, reader({}, "missing")), { status: "not_linked" });
  assert.deepEqual(await resolveActiveMoveLink(SUB_A, reader({}, "found", "replay")), { status: "not_linked" });
  assert.deepEqual(await resolveActiveMoveLink(SUB_A, { ...reader(), readLinkRow: async () => null }), { status: "not_linked" });
  await assert.rejects(resolveActiveMoveLink(SUB_A, reader({ method: "guess" })));
  await assert.rejects(resolveActiveMoveLink(SUB_A, reader({ move_user_id: "" })));
  await assert.rejects(resolveActiveMoveLink(SUB_A, reader({}, "found", "error")));
  await assert.rejects(resolveActiveMoveLink(SUB_A, { ...reader(), readLinkRow: async () => { throw new Error("db"); } }));

  const store = freshStore();
  const failing = { ...memoryPorts(store), resolveLink: async () => { throw new Error("db"); } };
  const verified = verifySummaryRequest(signed(summaryClaims()), ASK_SPKI, NOW + 1_000);
  assert.ok(verified.ok);
  assert.equal((await executeSummary(verified.command, failing)).status, 503);
});

/** Fake Supabase builder that records each chain as source-like text. */
function fakeClient(behaviour: (chain: string) => Promise<{ count: number | null; error: unknown }> | "hang"): { client: CountClient; chains: string[] } {
  const chains: string[] = [];
  const builder = (chain: string): ReturnType<ReturnType<CountClient["from"]>["select"]> => {
    const q = {
      eq: (c: string, v: string) => builder(`${chain}.eq('${c}', ${v === MOVE_X ? "USER" : `'${v}'`})`),
      neq: (c: string, v: string) => builder(`${chain}.neq('${c}', '${v}')`),
      is: (c: string, v: null) => builder(`${chain}.is('${c}', ${v})`),
      not: (c: string, o: string, v: null) => builder(`${chain}.not('${c}', '${o}', ${v})`),
      then: (resolve: (value: { count: number | null; error: unknown }) => unknown, reject: (e: unknown) => unknown) => {
        chains.push(chain);
        const outcome = behaviour(chain);
        if (outcome === "hang") return new Promise(() => {});
        return outcome.then(resolve, reject);
      },
    };
    return q as unknown as ReturnType<ReturnType<CountClient["from"]>["select"]>;
  };
  const client: CountClient = {
    from: (table) => ({ select: (columns, options) => builder(`from('${table}').select('${columns}', { count: '${options.count}', head: ${options.head} })`) }),
  };
  return { client, chains };
}

test("count semantics match getMoveAccountActivity in actions/save-my-move.ts exactly", async () => {
  const source = readFileSync(new URL("../../actions/save-my-move.ts", import.meta.url), "utf8");
  const start = source.indexOf("export async function getMoveAccountActivity");
  const block = source.slice(start, source.indexOf("return { movers, notes, inventories, comparisons, plans, reports };", start));
  const actual = [...block.matchAll(/owned\(\)\.(from\('[^']+'\)[^\n]*?)\),\n/g)].map((m) => m[1].replace("eq('user_id', user.id)", "eq('user_id', USER)"));
  assert.equal(actual.length, 6);
  assert.match(block, /const \[movers, notes, inventories, comparisons, plans, reports\] = await Promise\.all/);

  const { client, chains } = fakeClient(async () => ({ count: 1, error: null }));
  await countMoveAccount(client, MOVE_X);
  const order = ["movers", "notes", "inventories", "comparisons", "plans", "reports"];
  assert.deepEqual(MOVE_COUNT_QUERIES.map((q) => q.id), order);
  assert.deepEqual(chains, actual);
});

test("partial count failures: an error, a timeout, a bad value or a throw is null for that metric only", async () => {
  const { client } = fakeClient((chain) => {
    if (chain.includes(".not('notes'")) return Promise.resolve({ count: null, error: { message: "permission" } });
    if (chain.includes("payload->>step")) return "hang";
    if (chain.includes("saved_comparisons")) return Promise.resolve({ count: -1, error: null });
    if (chain.includes("saved_inventories")) return Promise.reject(new Error("socket"));
    if (chain.includes("archived_at")) return Promise.resolve({ count: 7, error: null });
    return Promise.resolve({ count: 0, error: null });
  });
  const started = Date.now();
  const counts = await countMoveAccount(client, MOVE_X, 50);
  assert.ok(Date.now() - started < COUNT_TIMEOUT_MS);
  assert.deepEqual(counts, { plans: 7, inventories: null, movers: 0, comparisons: null, reports: null, notes: null });

  const store = freshStore();
  store.counts.set(MOVE_X, { plans: 1, movers: 2.5, notes: 100, extra: 5 } as Record<string, number>);
  const result = await request(signed(summaryClaims()), { store });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.metrics, { plans: 1, inventories: null, movers: null, comparisons: null, reports: null, notes: 100 });

  const throwing = { ...memoryPorts(freshStore()), countForMoveUser: async () => { throw new Error("all down"); } };
  const verified = verifySummaryRequest(signed(summaryClaims()), ASK_SPKI, NOW + 1_000);
  assert.ok(verified.ok);
  const allNull = await executeSummary(verified.command, throwing);
  assert.equal(allNull.status, 200);
  assert.deepEqual(Object.values((allNull.body as { metrics: object }).metrics), [null, null, null, null, null, null]);
});

test("request shape: JSON only, size-limited, exactly assertion and signature", async () => {
  const body = signed(summaryClaims());
  assert.equal((await request(body, { contentType: "text/plain" })).status, 415);
  assert.equal((await request("x".repeat(MAX_SUMMARY_REQUEST_BYTES + 1))).status, 413);
  assert.equal((await request("{not json")).status, 400);
  assert.equal((await request([body])).status, 400);
  assert.equal((await request({ assertion: body.assertion })).status, 400);
  assert.equal((await request({ ...body, signature: `${body.signature}=` })).status, 403);
  assert.equal((await request(body, { read: async () => { throw new Error("aborted"); } })).status, 400);
});

test("rate limit: per subject within the window", async () => {
  const limiter = createSummaryRateLimiter({ perSubject: 2, perIp: 100 });
  const store = freshStore();
  assert.equal((await request(signed(summaryClaims()), { store, limiter })).status, 200);
  assert.equal((await request(signed(summaryClaims()), { store, limiter })).status, 200);
  const third = await request(signed(summaryClaims()), { store, limiter });
  assert.equal(third.status, 429);
  assert.equal((await request(signed(summaryClaims({ sub: SUB_B })), { store, limiter })).status, 200);
});

test("route and ports wiring: default-off handler, no-store, Node runtime, reads only plus the existing replay insert", () => {
  assert.deepEqual({ ...NO_STORE_HEADERS }, { "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex" });
  const route = readFileSync(new URL("../../app/api/specialist-identity/summary/route.ts", import.meta.url), "utf8");
  assert.match(route, /export const runtime = 'nodejs'/);
  assert.match(route, /export const dynamic = 'force-dynamic'/);
  assert.match(route, /handleSummaryRequest\(/);
  assert.match(route, /headers: NO_STORE_HEADERS/);
  assert.doesNotMatch(route, /export async function (GET|PUT|PATCH|DELETE)/);
  assert.doesNotMatch(route, /cookies|set-cookie|revalidate|unstable_cache/i);

  const admin = readFileSync(new URL("./network-summary-admin.ts", import.meta.url), "utf8");
  assert.match(admin, /^import "server-only";/);
  assert.doesNotMatch(admin, /\.(insert|update|upsert|delete)\(|\.rpc\(/);
  assert.match(admin, /consumeAssertion: \(input\) => revocation\.consumeAssertion\(input\)/);
  assert.doesNotMatch(admin, /provision/i);

  const pure = readFileSync(new URL("./network-summary.ts", import.meta.url), "utf8");
  assert.deepEqual([...pure.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]), ["node:crypto"]);
});
