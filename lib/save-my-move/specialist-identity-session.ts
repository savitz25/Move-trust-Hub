/**
 * Server-side Move session after a successful specialist consume.
 * Cookies are issued only through Supabase Auth verifyOtp of an admin
 * generateLink token. Unsigned cookies are refused. Failure and proof
 * responses never mint a session.
 */
import { supabaseAuthCookieNames } from "../supabase/auth-cookies";
import { recordSessionGeneration, unappliedDraftSessionIsActive } from "./session-generation";

export type SessionCookie = {
  name: string;
  value: string;
  options?: Record<string, unknown>;
};

export type ActiveConsumeLink = {
  moveUserId: string;
  sessionGeneration: number;
  appMetadata: Record<string, unknown>;
};

export type ConsumeSessionIssuePorts = {
  loadActiveLink: (
    askSub: string,
  ) => Promise<{ ok: true; link: ActiveConsumeLink } | { ok: false; reason: "revoked" | "tombstoned" | "missing" | "error" }>;
  writeAppMetadata: (moveUserId: string, metadata: Record<string, unknown>) => Promise<"ok" | "error">;
  mintAndVerify: (input: {
    moveUserId: string;
    sessionGeneration: number;
  }) => Promise<
    | { ok: true; cookies: SessionCookie[]; userId: string; sessionGeneration: number }
    | { ok: false }
  >;
};

export type ConsumeSessionIssueResult =
  | { issued: true; cookies: SessionCookie[]; moveUserId: string; sessionGeneration: number }
  | { issued: false; cookies: []; reason: string };

const BLOCKED_REASONS = new Set([
  "proof_required",
  "replayed",
  "revoked",
  "tombstoned",
]);

export function consumeAllowsSessionIssue(redeem: { status: number; body: Record<string, unknown> }): boolean {
  if (redeem.status !== 200) return false;
  if (redeem.body.ok !== true) return false;
  const reason = redeem.body.reason;
  if (typeof reason === "string" && BLOCKED_REASONS.has(reason)) return false;
  return typeof redeem.body.askSub === "string" && redeem.body.askSub.length > 0 && !redeem.body.askSub.includes("@");
}

function metadataGeneration(metadata: Record<string, unknown>): number | null {
  const raw = metadata.session_generation;
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0) return raw;
  if (typeof raw === "string" && /^[0-9]+$/.test(raw)) return Number(raw);
  return null;
}

function authCookiesFrom(cookies: SessionCookie[]): SessionCookie[] {
  const allowed = new Set(supabaseAuthCookieNames(cookies.map((cookie) => cookie.name)));
  return cookies.filter((cookie) => allowed.has(cookie.name) && cookie.value.length > 0);
}

export async function issueConsumeSession(
  redeem: { status: number; body: Record<string, unknown> },
  ports: ConsumeSessionIssuePorts,
): Promise<ConsumeSessionIssueResult> {
  if (!consumeAllowsSessionIssue(redeem)) {
    return { issued: false, cookies: [], reason: "not_success" };
  }
  const askSub = String(redeem.body.askSub);
  const loaded = await ports.loadActiveLink(askSub);
  if (loaded.ok === false) {
    return { issued: false, cookies: [], reason: loaded.reason };
  }
  const { link } = loaded;
  if (!Number.isInteger(link.sessionGeneration) || link.sessionGeneration < 0) {
    return { issued: false, cookies: [], reason: "generation_rejected" };
  }
  if (metadataGeneration(link.appMetadata) !== link.sessionGeneration) {
    const written = await ports.writeAppMetadata(
      link.moveUserId,
      recordSessionGeneration(link.appMetadata, link.sessionGeneration),
    );
    if (written !== "ok") {
      return { issued: false, cookies: [], reason: "metadata_write_failed" };
    }
  }
  const minted = await ports.mintAndVerify({
    moveUserId: link.moveUserId,
    sessionGeneration: link.sessionGeneration,
  });
  if (!minted.ok) {
    return { issued: false, cookies: [], reason: "session_unavailable" };
  }
  if (minted.userId !== link.moveUserId || minted.sessionGeneration !== link.sessionGeneration) {
    return { issued: false, cookies: [], reason: "session_mismatch" };
  }
  const cookies = authCookiesFrom(minted.cookies);
  if (cookies.length === 0) {
    return { issued: false, cookies: [], reason: "unsigned_cookie_refused" };
  }
  const active = unappliedDraftSessionIsActive({
    appMetadata: { ...link.appMetadata, session_generation: link.sessionGeneration },
    link: { revoked: false, sessionGeneration: link.sessionGeneration, revokedBeforeAt: null },
    iat: Math.floor(Date.now() / 1000),
  });
  if (!active) {
    return { issued: false, cookies: [], reason: "session_inactive" };
  }
  return {
    issued: true,
    cookies,
    moveUserId: link.moveUserId,
    sessionGeneration: link.sessionGeneration,
  };
}
