import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  BEGIN_PATH,
  WORKSPACE_PATH,
  askSignedOutSignInUrl,
  classifyAuthSessionRead,
  classifyRevocationForSilentEntry,
  hasSpecialistAuthCookie,
  resolveSilentEntry,
  silentEntryEnabled,
  silentEntryHandlesPath,
  silentEntryRequestIsPrefetch,
  silentEntryRoutePlan,
} from "./silent-entry.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const ready = {
  session: "signed-out" as const,
  silentEnabled: true,
  sessionCheckReady: true,
  attemptCookie: null,
  preserveGuest: false,
};

function classifiedReason(input: {
  cookiePresent: boolean;
  userPresent: boolean;
  error?: unknown;
  thrown?: unknown;
}): string {
  const result = classifyAuthSessionRead(input);
  if (result.outcome === "continue") return "continue";
  return result.reason;
}

test("silent-entry flag is exact true and defaults off", () => {
  assert.equal(silentEntryEnabled({}), false);
  assert.equal(silentEntryEnabled({ MOVE_ASK_SILENT_ENTRY_ENABLED: "TRUE" }), false);
  assert.equal(silentEntryEnabled({ MOVE_ASK_SILENT_ENTRY_ENABLED: "1" }), false);
  assert.equal(silentEntryEnabled({ MOVE_ASK_SILENT_ENTRY_ENABLED: "true" }), true);
});

test("flag off keeps the current guest workspace", () => {
  const decision = resolveSilentEntry({ ...ready, silentEnabled: false });
  assert.equal(decision.action, "render");
  assert.equal(silentEntryRoutePlan(decision).location, WORKSPACE_PATH);
});

test("silent on without the existing one-click gate does not start begin", () => {
  const decision = resolveSilentEntry({ ...ready, sessionCheckReady: false });
  assert.equal(decision.action, "render");
});

test("a valid Ask session check is the existing begin path", () => {
  const decision = resolveSilentEntry(ready);
  assert.equal(decision.action, "begin");
  if (decision.action !== "begin") return;
  assert.equal(decision.location, BEGIN_PATH);
  const plan = silentEntryRoutePlan(decision);
  assert.equal(plan.setAttemptCookie, true);
  assert.notEqual(plan.location, WORKSPACE_PATH);
});

test("an existing specialist session does not start the check", () => {
  const decision = resolveSilentEntry({ ...ready, session: "verified", attemptCookie: "1" });
  assert.equal(decision.action, "render");
  assert.equal(silentEntryRoutePlan(decision).setAttemptCookie, false);
});

test("signed-out fallback is the central Ask sign-in with a fixed return", () => {
  const decision = resolveSilentEntry({ ...ready, attemptCookie: "1" });
  assert.equal(decision.action, "ask-sign-in");
  if (decision.action !== "ask-sign-in") return;
  const url = new URL(decision.location);
  assert.equal(url.origin, "https://www.asktrusthub.com");
  assert.equal(url.pathname, "/my/sign-in");
  assert.equal(url.searchParams.get("next"), "/my/specialist-continue?hub=move");
  assert.equal(url.username, "");
  assert.equal(url.password, "");
  assert.equal(url.hash, "");
  assert.equal(decision.location, askSignedOutSignInUrl());
  assert.equal(silentEntryRoutePlan(decision).setAttemptCookie, false);
});

test("a second guest visit does not redirect back to begin", () => {
  const first = resolveSilentEntry(ready);
  assert.equal(first.action, "begin");
  const second = resolveSilentEntry({ ...ready, attemptCookie: "1" });
  assert.equal(second.action, "ask-sign-in");
  const seen = [silentEntryRoutePlan(first).location, silentEntryRoutePlan(second).location];
  assert.equal(seen.includes(WORKSPACE_PATH), false);
  assert.notEqual(seen[0], seen[1]);
});

test("demo and public research paths stay on the specialist site", () => {
  assert.equal(resolveSilentEntry({ ...ready, preserveGuest: true }).action, "render");
  assert.equal(silentEntryHandlesPath("/my-move"), true);
  for (const path of ["/tools/move-quote-check", "/companies", "/verify-dot", "/moving-calculator", "/local-movers"]) {
    assert.equal(silentEntryHandlesPath(path), false, path);
  }
});

test("auth cookie detection matches the specialist session cookie", () => {
  assert.equal(hasSpecialistAuthCookie(["sb-jhjztnisugdsuliriajp-auth-token"]), true);
  assert.equal(hasSpecialistAuthCookie(["sb-ref-auth-token.0"]), true);
  assert.equal(hasSpecialistAuthCookie(["__Host-mth-silent-entry"]), false);
});

test("create-password bypass from PR 324 stays on the verified account branch", () => {
  const page = readFileSync(join(root, "app/(move)/my-move/page.tsx"), "utf8");
  const arrival = readFileSync(join(root, "lib/save-my-move/one-click-arrival.ts"), "utf8");
  assert.match(page, /myMoveLandingPath/);
  assert.match(page, /\/my-move\/create-password/);
  assert.match(arrival, /specialistArrivalSkipsCreatePassword/);
  assert.equal(page.includes("getAuthenticatedUser"), false);
  assert.match(page, /session\.state !== 'verified'/);
  const guestBranch = page.slice(page.indexOf("session.state !== 'verified'"), page.indexOf("if (user && !demo)"));
  assert.match(guestBranch, /SILENT_ENTRY_ROUTE/);
  assert.match(guestBranch, /resolveSilentEntry/);
  assert.match(guestBranch, /preserveGuest: demo/);
  assert.equal(guestBranch.includes("create-password"), false);
  assert.equal(guestBranch.includes("signOut"), false);
  const verifiedBranch = page.slice(page.indexOf("if (user && !demo)"));
  assert.match(verifiedBranch, /myMoveLandingPath/);
  assert.match(verifiedBranch, /\/my-move\/create-password/);
});

test("revoke verifier is not gated by the silent-entry flag", () => {
  const source = readFileSync(join(root, "lib/save-my-move/specialist-revocation.ts"), "utf8");
  assert.match(source, /export function productionRevokeVerifier/);
  assert.equal(source.includes("SILENT_ENTRY"), false);
  assert.equal(source.includes("MOVE_ASK_SILENT_ENTRY_ENABLED"), false);
});

test("a present auth cookie is not a verified session", () => {
  assert.equal(hasSpecialistAuthCookie(["sb-jhjztnisugdsuliriajp-auth-token"]), true);
  assert.deepEqual(
    classifyAuthSessionRead({ cookiePresent: true, userPresent: false, error: null }),
    { outcome: "signed-out", reason: "expired" },
  );
  const decision = resolveSilentEntry(ready);
  assert.equal(decision.action, "begin");
  assert.equal(silentEntryRoutePlan(decision).setAttemptCookie, true);
});

test("expired, malformed, revoked, and missing cookies are signed out", () => {
  assert.deepEqual(
    classifyAuthSessionRead({ cookiePresent: false, userPresent: false, error: { message: "fetch failed" } }),
    { outcome: "signed-out", reason: "missing" },
  );
  assert.deepEqual(
    classifyAuthSessionRead({ cookiePresent: true, userPresent: false, error: { message: "Auth session missing!" } }),
    { outcome: "signed-out", reason: "malformed" },
  );
  for (const error of [
    { code: "refresh_token_not_found" },
    { code: "refresh_token_already_used" },
    { code: "invalid_refresh_token" },
    { message: "JWT expired" },
    { message: "Token has expired" },
    { message: "Session expired" },
  ]) {
    assert.equal(classifiedReason({ cookiePresent: true, userPresent: false, error }), "expired", JSON.stringify(error));
  }
  for (const error of [
    { code: "bad_jwt" },
    { code: "invalid_jwt" },
    { message: "invalid jwt" },
    { message: "unable to parse token" },
    { message: "invalid claim" },
    { message: "malformed token" },
    { status: 401, message: "unauthorized" },
  ]) {
    assert.equal(classifiedReason({ cookiePresent: true, userPresent: false, error }), "malformed", JSON.stringify(error));
  }
  for (const error of [
    { code: "session_not_found" },
    { code: "user_not_found" },
    { code: "user_banned" },
    { message: "session not found" },
    { message: "user not found" },
    { message: "token revoked" },
  ]) {
    assert.equal(classifiedReason({ cookiePresent: true, userPresent: false, error }), "revoked", JSON.stringify(error));
  }
  const signedOut = resolveSilentEntry({ ...ready, session: "signed-out", attemptCookie: "1" });
  assert.equal(signedOut.action, "ask-sign-in");
  assert.equal(silentEntryRoutePlan(signedOut).setAttemptCookie, false);
});

test("an unreadable session or revocation store does not start begin or sign the user out", () => {
  assert.deepEqual(
    classifyAuthSessionRead({ cookiePresent: true, userPresent: false, thrown: new Error("connect ECONNRESET") }),
    { outcome: "indeterminate", reason: "session_unread" },
  );
  assert.deepEqual(
    classifyAuthSessionRead({ cookiePresent: true, userPresent: false, error: { name: "AuthRetryableFetchError", status: 0 } }),
    { outcome: "indeterminate", reason: "session_unread" },
  );
  assert.equal(
    classifyAuthSessionRead({ cookiePresent: true, userPresent: false, error: { status: 503, message: "unavailable" } }).outcome,
    "indeterminate",
  );
  assert.equal(
    classifyAuthSessionRead({ cookiePresent: true, userPresent: false, error: { status: 401 } }).outcome,
    "indeterminate",
  );
  assert.equal(
    classifyAuthSessionRead({
      cookiePresent: true,
      userPresent: true,
      error: { message: "temporary" },
    }).outcome,
    "indeterminate",
  );
  assert.equal(
    classifyAuthSessionRead({ cookiePresent: true, userPresent: true, error: null }).outcome,
    "continue",
  );
  for (const reason of ["LINK_QUERY_FAILED", "LINK_STORE_UNAVAILABLE", "LINK_AMBIGUOUS", "SOMETHING_NEW"]) {
    const revocation = classifyRevocationForSilentEntry({ ok: false, reason });
    assert.equal(revocation.state, "indeterminate", reason);
    const decision = resolveSilentEntry({ ...ready, session: revocation.state, attemptCookie: "1" });
    assert.equal(decision.action, "render", reason);
    assert.equal(silentEntryRoutePlan(decision).setAttemptCookie, false, reason);
  }
  for (const reason of ["LINK_REVOKED", "SESSION_GENERATION_MISMATCH", "SESSION_REVOKED_BEFORE_IAT", "LINK_MISSING", "LINK_UNREADABLE"]) {
    assert.deepEqual(classifyRevocationForSilentEntry({ ok: false, reason }), { state: "signed-out", reason: "revoked" });
  }
  assert.deepEqual(classifyRevocationForSilentEntry({ ok: true, reason: "ALLOW" }), { state: "verified" });
});

test("prefetch does not read the session or consume an attempt", () => {
  assert.equal(silentEntryRequestIsPrefetch(new Headers({ purpose: "prefetch" })), true);
  assert.equal(silentEntryRequestIsPrefetch(new Headers({ "sec-purpose": "prefetch" })), true);
  assert.equal(silentEntryRequestIsPrefetch(new Headers({ "next-router-prefetch": "1" })), true);
  assert.equal(silentEntryRequestIsPrefetch(new Headers({ "next-router-prefetch": "2" })), true);
  assert.equal(silentEntryRequestIsPrefetch(new Headers({ "next-router-segment-prefetch": "/my-move" })), true);
  assert.equal(silentEntryRequestIsPrefetch(new Headers({ "x-middleware-prefetch": "1" })), true);
  assert.equal(silentEntryRequestIsPrefetch(new Headers()), false);
  const page = readFileSync(join(root, "app/(move)/my-move/page.tsx"), "utf8");
  const route = readFileSync(join(root, "app/api/specialist-identity/silent-entry/route.ts"), "utf8");
  const reader = readFileSync(join(root, "lib/save-my-move/silent-entry-session.ts"), "utf8");
  const chip = readFileSync(join(root, "components/save-my-move/account-header-chip.tsx"), "utf8");
  const nav = readFileSync(join(root, "components/save-my-move/my-move-nav-link.tsx"), "utf8");
  assert.ok(page.indexOf("silentEntryRequestIsPrefetch(") < page.indexOf("readSilentEntrySession("));
  assert.equal(page.includes("hasSpecialistAuthCookie"), false);
  assert.equal(page.includes("hasLocalSession"), false);
  assert.ok(route.indexOf("silentEntryRequestIsPrefetch(") < route.indexOf("readSilentEntrySession("));
  assert.match(route, /status: 204/);
  assert.equal(route.includes("signOut"), false);
  assert.equal(route.includes("hasSpecialistAuthCookie"), false);
  assert.match(reader, /enforceCustomerResearch/);
  assert.equal(reader.includes("getAuthenticatedUser"), false);
  assert.equal(reader.includes("signOut"), false);
  assert.ok(reader.indexOf("reason: 'missing'") < reader.indexOf(".auth.getUser"));
  assert.equal(chip.includes("next/link"), false);
  assert.equal(chip.includes("silent-entry"), false);
  assert.equal(chip.includes("/api/specialist-identity/begin"), false);
  assert.match(chip, /<a[\s\S]*href=\{model\.href\}/);
  assert.match(nav, /prefetch=\{false\}/);
  assert.match(nav, /href="\/my-move"/);
});
