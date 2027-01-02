import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  BEGIN_PATH,
  WORKSPACE_PATH,
  askSignedOutSignInUrl,
  hasSpecialistAuthCookie,
  resolveSilentEntry,
  silentEntryEnabled,
  silentEntryHandlesPath,
  silentEntryRoutePlan,
} from "./silent-entry.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const ready = {
  hasLocalSession: false,
  silentEnabled: true,
  sessionCheckReady: true,
  attemptCookie: null,
  preserveGuest: false,
};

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
  const decision = resolveSilentEntry({ ...ready, hasLocalSession: true, attemptCookie: "1" });
  assert.equal(decision.action, "render");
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

test("create-password bypass from PR 324 stays on the account page", () => {
  const page = readFileSync(join(root, "app/(move)/my-move/page.tsx"), "utf8");
  const arrival = readFileSync(join(root, "lib/save-my-move/one-click-arrival.ts"), "utf8");
  assert.match(page, /myMoveLandingPath/);
  assert.match(page, /\/my-move\/create-password/);
  assert.match(arrival, /specialistArrivalSkipsCreatePassword/);
  assert.match(page, /if \(!user\)/);
  const guestBranch = page.slice(page.indexOf("if (!user)"), page.indexOf("if (user && !demo)"));
  assert.match(guestBranch, /SILENT_ENTRY_ROUTE/);
  assert.match(guestBranch, /resolveSilentEntry/);
  assert.equal(guestBranch.includes("create-password"), false);
});

test("revoke verifier is not gated by the silent-entry flag", () => {
  const source = readFileSync(join(root, "lib/save-my-move/specialist-revocation.ts"), "utf8");
  assert.match(source, /export function productionRevokeVerifier/);
  assert.equal(source.includes("SILENT_ENTRY"), false);
  assert.equal(source.includes("MOVE_ASK_SILENT_ENTRY_ENABLED"), false);
});
