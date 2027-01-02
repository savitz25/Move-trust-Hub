/**
 * MTH-FINAL-004A: Move reference endpoint for the My TrustHub network summary.
 * Contract: Ask docs/mth-final-003/SUMMARY-CONTRACT.md (mth-network-summary/1).
 *
 * Pure module. No database, no network, no Next.js imports. The route injects
 * production ports from network-summary-admin.ts.
 *
 * Returns counts only for the Move account linked to the verified Ask subject.
 * It never returns rows, names, note text, email, or Move user ids.
 *
 * Env names, never values:
 * MOVE_NETWORK_SUMMARY_ENABLED (exactly "true"; default off)
 * MTH_SPECIALIST_IDENTITY_VERIFY_KEY (existing Ask public key, base64 SPKI DER)
 */
import { createPublicKey, verify } from "node:crypto";

export const MOVE_NETWORK_SUMMARY_FLAG = "MOVE_NETWORK_SUMMARY_ENABLED";
export const MOVE_SUMMARY_AUDIENCE = "https://www.movetrusthub.com";
export const MOVE_SUMMARY_ISSUER = "https://www.asktrusthub.com";
export const MOVE_SUMMARY_PURPOSE = "move.summary:read";
export const IDENTITY_CONTRACT = "mth-specialist-identity/1";
export const IDENTITY_KEY_ID = "mth-specialist-identity/1";
export const NETWORK_SUMMARY_CONTRACT = "mth-network-summary/1";
export const MAX_SUMMARY_ASSERTION_TTL_MS = 30_000;
export const MAX_SUMMARY_CLOCK_SKEW_MS = 5_000;
export const MAX_SUMMARY_REQUEST_BYTES = 4_096;
export const COUNT_TIMEOUT_MS = 1_500;
export const NO_STORE_HEADERS = Object.freeze({
  "Cache-Control": "no-store, private",
  "X-Robots-Tag": "noindex",
});

/** Metric ids match Ask HUB_SUMMARY_DEFINITIONS.move. Order is the response order. */
export const MOVE_SUMMARY_METRIC_IDS = ["plans", "inventories", "movers", "comparisons", "reports", "notes"] as const;
export type MoveSummaryMetricId = (typeof MOVE_SUMMARY_METRIC_IDS)[number];
export type MoveSummaryCounts = Record<MoveSummaryMetricId, number | null>;

type Env = Record<string, string | undefined>;

export type SummaryCommand = { askSub: string; jti: string; assertionExpiresAt: string };

export type LinkResolution = { status: "active"; moveUserId: string } | { status: "not_linked" };

export type SummaryPorts = {
  /** Active, unrevoked, non-tombstoned link for this Ask subject. Throws when the read fails. */
  resolveLink: (askSub: string) => Promise<LinkResolution>;
  /** Atomic single use across instances. Throws when the store cannot answer. */
  consumeAssertion: (input: { jti: string; askSub: string; expiresAt: string }) => Promise<"new" | "replay">;
  /** Existing Move owner-scoped counts. A failed count is null, never 0. */
  countForMoveUser: (moveUserId: string) => Promise<Partial<Record<MoveSummaryMetricId, number | null>>>;
};

/** Reads the production ports perform. Each throws when the store cannot answer. */
export type LinkReader = {
  /** Existing tombstoneConsumeDecision result for the subject alone. */
  subjectTombstone: (askSub: string) => Promise<"replay" | "clear" | "absent" | "error">;
  readLinkRow: (askSub: string) => Promise<unknown>;
  /** found: the Move auth user exists. missing: GoTrue answered 404 or no user. */
  moveUserExists: (moveUserId: string) => Promise<"found" | "missing">;
};

/**
 * Active verified Ask-to-Move link, the same rule the existing continuation
 * and revoke paths apply: a row in consumer_identity_links for this exact
 * ask_sub, revoked_at null, a known link method, a Move user that still
 * exists, and no identity tombstone for the subject.
 * Unlike continuation, a missing link never provisions an account.
 */
export async function resolveActiveMoveLink(askSub: string, reader: LinkReader): Promise<LinkResolution> {
  const tombstone = await reader.subjectTombstone(askSub);
  if (tombstone === "error") throw new Error("tombstone_unreadable");
  if (tombstone === "replay") return { status: "not_linked" };
  const data = await reader.readLinkRow(askSub);
  if (!data || typeof data !== "object") return { status: "not_linked" };
  const row = data as Record<string, unknown>;
  if (row.ask_sub !== askSub) return { status: "not_linked" };
  if (row.revoked_at != null) return { status: "not_linked" };
  const method = row.method === "verified_ownership" || row.method === "new_specialist_account";
  const moveUserId = typeof row.move_user_id === "string" ? row.move_user_id : "";
  if (!method || !moveUserId) throw new Error("link_unreadable");
  if ((await reader.moveUserExists(moveUserId)) !== "found") return { status: "not_linked" };
  return { status: "active", moveUserId };
}

export type SummaryHttpResult = { status: number; body: Record<string, unknown> };

export type SummaryResponseBody =
  | { contract: typeof NETWORK_SUMMARY_CONTRACT; hub: "move"; status: "ok"; metrics: MoveSummaryCounts }
  | { contract: typeof NETWORK_SUMMARY_CONTRACT; hub: "move"; status: "not_linked" };

type SummaryClaims = {
  aud: string;
  contract: string;
  exp: number;
  iat: number;
  iss: string;
  jti: string;
  keyId: string;
  purpose: string;
  sub: string;
};

/** Default off. The endpoint also stays closed when no verify key is configured. */
export function moveNetworkSummaryEnabled(env: Env): boolean {
  return env[MOVE_NETWORK_SUMMARY_FLAG] === "true" && Boolean(env.MTH_SPECIALIST_IDENTITY_VERIFY_KEY?.trim());
}

function rejected(status: number, reason: string): SummaryHttpResult {
  return { status, body: { ok: false, reason } };
}

/**
 * Verifies a summary assertion. Only the exact summary claim set is accepted:
 * a continue or revoke assertion carries email, nonceHash, centralExp or unlink
 * and a different purpose, so it fails the key-set check and the purpose check.
 */
export function verifySummaryRequest(
  input: unknown,
  publicSpki: string,
  nowMs: number,
): { ok: true; command: SummaryCommand } | { ok: false; status: number; reason: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, status: 400, reason: "claims_rejected" };
  const body = input as Record<string, unknown>;
  const keys = Object.keys(body).sort().join(",");
  if (keys !== "assertion,signature") return { ok: false, status: 400, reason: "claims_rejected" };
  const { assertion, signature } = body;
  if (typeof assertion !== "string" || typeof signature !== "string" || !assertion || !signature) {
    return { ok: false, status: 400, reason: "claims_rejected" };
  }
  if (!verifySignature(assertion, signature, publicSpki)) return { ok: false, status: 403, reason: "signature_rejected" };
  const claims = parseSummaryClaims(assertion);
  if (!claims) return { ok: false, status: 403, reason: "claims_rejected" };
  if (claims.purpose !== MOVE_SUMMARY_PURPOSE) return { ok: false, status: 403, reason: "purpose_rejected" };
  if (claims.iss !== MOVE_SUMMARY_ISSUER) return { ok: false, status: 403, reason: "issuer_rejected" };
  if (claims.aud !== MOVE_SUMMARY_AUDIENCE) return { ok: false, status: 403, reason: "audience_rejected" };
  if (claims.iat > nowMs + MAX_SUMMARY_CLOCK_SKEW_MS) return { ok: false, status: 403, reason: "claims_rejected" };
  if (!(claims.exp > claims.iat) || claims.exp - claims.iat > MAX_SUMMARY_ASSERTION_TTL_MS) {
    return { ok: false, status: 403, reason: "claims_rejected" };
  }
  if (nowMs > claims.exp + MAX_SUMMARY_CLOCK_SKEW_MS) return { ok: false, status: 403, reason: "expired" };
  return {
    ok: true,
    command: { askSub: claims.sub, jti: claims.jti, assertionExpiresAt: new Date(claims.exp).toISOString() },
  };
}

/** Byte-exact claim set and key order, as Ask summaryAssertionClaims serializes it. */
export function parseSummaryClaims(assertion: string): SummaryClaims | null {
  try {
    const parsed = JSON.parse(assertion) as SummaryClaims;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const ordered = {
      aud: parsed.aud,
      contract: parsed.contract,
      exp: parsed.exp,
      iat: parsed.iat,
      iss: parsed.iss,
      jti: parsed.jti,
      keyId: parsed.keyId,
      purpose: parsed.purpose,
      sub: parsed.sub,
    };
    if (JSON.stringify(ordered) !== assertion) return null;
    if (parsed.contract !== IDENTITY_CONTRACT || parsed.keyId !== IDENTITY_KEY_ID) return null;
    if (!Number.isInteger(parsed.exp) || !Number.isInteger(parsed.iat)) return null;
    if (!identityToken(parsed.sub) || !identityToken(parsed.jti)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function identityToken(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200 && !value.includes("@") && value.trim() === value;
}

function verifySignature(body: string, signature: string, publicSpki: string): boolean {
  try {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(signature)) return false;
    const raw = Buffer.from(signature, "base64");
    if (raw.length !== 64 || raw.toString("base64") !== signature) return false;
    const key = createPublicKey({ key: Buffer.from(publicSpki, "base64"), format: "der", type: "spki" });
    if (key.asymmetricKeyType !== "ed25519") return false;
    return verify(null, Buffer.from(body), key, raw);
  } catch {
    return false;
  }
}

/**
 * Link first, then single use, then counts.
 * An unlinked subject gets not_linked without a replay write: Move's identity
 * schema ties consumed_assertions.ask_sub to a link row, and a replayed
 * not_linked answer reveals nothing new within its 30 second lifetime.
 */
export async function executeSummary(command: SummaryCommand, ports: SummaryPorts): Promise<SummaryHttpResult> {
  let link: LinkResolution;
  try {
    link = await ports.resolveLink(command.askSub);
  } catch {
    return rejected(503, "unavailable");
  }
  if (link.status !== "active") {
    const body: SummaryResponseBody = { contract: NETWORK_SUMMARY_CONTRACT, hub: "move", status: "not_linked" };
    return { status: 200, body };
  }
  if (!link.moveUserId) return rejected(503, "unavailable");

  let consumed: "new" | "replay";
  try {
    consumed = await ports.consumeAssertion({ jti: command.jti, askSub: command.askSub, expiresAt: command.assertionExpiresAt });
  } catch {
    return rejected(503, "unavailable");
  }
  if (consumed !== "new") return rejected(403, "replayed");

  let raw: Partial<Record<MoveSummaryMetricId, number | null>>;
  try {
    raw = await ports.countForMoveUser(link.moveUserId);
  } catch {
    raw = {};
  }
  const body: SummaryResponseBody = {
    contract: NETWORK_SUMMARY_CONTRACT,
    hub: "move",
    status: "ok",
    metrics: normalizeCounts(raw),
  };
  return { status: 200, body };
}

/** Only the six registry ids. Anything that is not a non-negative integer becomes null. */
export function normalizeCounts(raw: Partial<Record<MoveSummaryMetricId, number | null>> | null | undefined): MoveSummaryCounts {
  const out = {} as MoveSummaryCounts;
  for (const id of MOVE_SUMMARY_METRIC_IDS) {
    const value = raw?.[id];
    out[id] = typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
  }
  return out;
}

export type SummaryRateLimiter = (keys: { askSub: string; ip: string }, nowMs: number) => boolean;

/**
 * Per-instance limiter, the same pattern as Move's client-errors route. Ask
 * calls from shared server egress, so the per-IP ceiling is deliberately wide;
 * the per-subject limit is the real bound.
 */
export function createSummaryRateLimiter(options: { perSubject?: number; perIp?: number; windowMs?: number } = {}): SummaryRateLimiter {
  const perSubject = options.perSubject ?? 30;
  const perIp = options.perIp ?? 1_200;
  const windowMs = options.windowMs ?? 60_000;
  const hits = new Map<string, { count: number; resetAt: number }>();
  const take = (key: string, max: number, now: number) => {
    const row = hits.get(key);
    if (!row || row.resetAt <= now) {
      if (hits.size > 10_000) hits.clear();
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (row.count >= max) return false;
    row.count += 1;
    return true;
  };
  return ({ askSub, ip }, now) => take(`ip:${ip}`, perIp, now) && take(`sub:${askSub}`, perSubject, now);
}

/**
 * Full request handling for the route. Flag off answers 404 before the body is
 * read. Ports are created only after the assertion verifies.
 */
export async function handleSummaryRequest(input: {
  env: Env;
  contentType: string | null;
  contentLength: string | null;
  readBody: () => Promise<string>;
  ip: string;
  nowMs: number;
  ports: () => Promise<SummaryPorts>;
  rateLimit: SummaryRateLimiter;
}): Promise<SummaryHttpResult> {
  if (!moveNetworkSummaryEnabled(input.env)) return rejected(404, "not_found");
  const publicSpki = input.env.MTH_SPECIALIST_IDENTITY_VERIFY_KEY?.trim() ?? "";
  if (!/^application\/json(\s*;|$)/i.test(input.contentType ?? "")) return rejected(415, "claims_rejected");
  const declared = Number(input.contentLength ?? "0");
  if (Number.isFinite(declared) && declared > MAX_SUMMARY_REQUEST_BYTES) return rejected(413, "claims_rejected");
  let text: string;
  try {
    text = await input.readBody();
  } catch {
    return rejected(400, "claims_rejected");
  }
  if (Buffer.byteLength(text, "utf8") > MAX_SUMMARY_REQUEST_BYTES) return rejected(413, "claims_rejected");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return rejected(400, "claims_rejected");
  }
  const verified = verifySummaryRequest(parsed, publicSpki, input.nowMs);
  if (!verified.ok) return rejected(verified.status, verified.reason);
  if (!input.rateLimit({ askSub: verified.command.askSub, ip: input.ip }, input.nowMs)) return rejected(429, "rate_limited");
  let ports: SummaryPorts;
  try {
    ports = await input.ports();
  } catch {
    return rejected(503, "unavailable");
  }
  return executeSummary(verified.command, ports);
}

/* ------------------------------------------------------------------------ */
/* Existing Move account count semantics (actions/save-my-move.ts            */
/* getMoveAccountActivity), owner-scoped by an explicit Move user id.        */
/* ------------------------------------------------------------------------ */

export type CountFilter =
  | { op: "not"; column: string; operator: "is"; value: null }
  | { op: "neq"; column: string; value: string }
  | { op: "is"; column: string; value: null }
  | { op: "eq"; column: string; value: string };

export const MOVE_COUNT_QUERIES: ReadonlyArray<{ id: MoveSummaryMetricId; table: string; filters: readonly CountFilter[] }> = [
  { id: "movers", table: "saved_movers", filters: [] },
  { id: "notes", table: "saved_movers", filters: [{ op: "not", column: "notes", operator: "is", value: null }, { op: "neq", column: "notes", value: "" }] },
  { id: "inventories", table: "saved_inventories", filters: [] },
  { id: "comparisons", table: "saved_comparisons", filters: [] },
  { id: "plans", table: "saved_move_plans", filters: [{ op: "is", column: "archived_at", value: null }] },
  { id: "reports", table: "saved_move_plans", filters: [{ op: "is", column: "archived_at", value: null }, { op: "eq", column: "payload->>step", value: "report" }] },
];

type CountResult = { count: number | null; error: unknown };
/** Structural subset of the Supabase query builder used by the count queries. */
export type CountQuery = PromiseLike<CountResult> & {
  eq: (column: string, value: string) => CountQuery;
  neq: (column: string, value: string) => CountQuery;
  is: (column: string, value: null) => CountQuery;
  not: (column: string, operator: string, value: null) => CountQuery;
};
export type CountClient = {
  from: (table: string) => { select: (columns: string, options: { count: "exact"; head: true }) => CountQuery };
};

function applyFilter(query: CountQuery, filter: CountFilter): CountQuery {
  if (filter.op === "not") return query.not(filter.column, filter.operator, filter.value);
  if (filter.op === "neq") return query.neq(filter.column, filter.value);
  if (filter.op === "is") return query.is(filter.column, filter.value);
  return query.eq(filter.column, filter.value);
}

async function exactCount(run: () => PromiseLike<CountResult>, timeoutMs: number): Promise<number | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    const result = await Promise.race([Promise.resolve(run()), timeout]);
    if (!result || result.error || result.count == null || !Number.isInteger(result.count) || result.count < 0) return null;
    return result.count;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Six exact head counts in parallel. Each failure or timeout is null for that metric only. */
export async function countMoveAccount(client: CountClient, moveUserId: string, timeoutMs = COUNT_TIMEOUT_MS): Promise<MoveSummaryCounts> {
  const values = await Promise.all(MOVE_COUNT_QUERIES.map(({ table, filters }) => exactCount(() => {
    let query = client.from(table).select("id", { count: "exact", head: true }).eq("user_id", moveUserId);
    for (const filter of filters) query = applyFilter(query, filter);
    return query;
  }, timeoutMs)));
  const raw: Partial<Record<MoveSummaryMetricId, number | null>> = {};
  MOVE_COUNT_QUERIES.forEach(({ id }, index) => {
    raw[id] = values[index] ?? null;
  });
  return normalizeCounts(raw);
}
