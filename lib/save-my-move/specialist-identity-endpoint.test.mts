import assert from "node:assert/strict";
import { createHash, createPrivateKey, sign } from "node:crypto";
import test from "node:test";

import {
  MOVE_ACCESS_JWT_MAX_SECONDS,
  postSpecialistConsume,
  postSpecialistSessionRevoke,
  rememberVerifiedLink,
  resetSyntheticMoveIdentity,
  selectExistingByEmail,
  specialistSession,
} from "./specialist-identity-endpoint.ts";

const PRIVATE = "MC4CAQAwBQYDK2VwBCIEIKKgizt8imbOhjFXt9rg7IAvTYnhH++cGoaUt3pe6kng";
const ENV = { MTH_SPECIALIST_IDENTITY_SYNTHETIC: "local-test" };
const NOW = 1_700_000_000_000;
const COOKIE = "cookie-value";

function nonceHash(cookie: string): string {
  return createHash("sha256").update(cookie).digest("hex");
}

function signed(overrides: Record<string, unknown> = {}) {
  const claims = {
    aud: "https://synthetic.movetrusthub.test",
    centralExp: NOW + 60 * 60 * 1000,
    contract: "mth-specialist-identity/1",
    email: "",
    emailVerified: false,
    exp: NOW + 60_000,
    iat: NOW,
    jti: "jti-1",
    keyId: "mth-specialist-identity/1",
    nonceHash: nonceHash(COOKIE),
    purpose: "move.workspace:continue",
    sub: "central-a",
    unlink: false,
    ...overrides,
  };
  const body = JSON.stringify(claims);
  const key = createPrivateKey({ key: Buffer.from(PRIVATE, "base64"), format: "der", type: "pkcs8" });
  return { assertion: body, signature: sign(null, Buffer.from(body), key).toString("base64"), nonceCookie: COOKIE, now: NOW };
}

test("a verified new customer is created, a collision is not linked, and an unverified email is refused", () => {
  resetSyntheticMoveIdentity();
  assert.equal(selectExistingByEmail().reason, "email_lookup_refused");
  assert.equal(selectExistingByEmail().selectedSpecialistSubject, null);
  const unverified = postSpecialistConsume(signed({ jti: "jti-unverified", email: "same@example.com", emailVerified: false }), ENV);
  assert.equal(unverified.status, 403);
  assert.equal(unverified.body.reason, "email_unverified");
  assert.equal(postSpecialistConsume(signed({ jti: "jti-unverified", email: "same@example.com", emailVerified: true }), ENV).body.reason, "replayed");
  const collision = postSpecialistConsume({
    ...signed({ jti: "jti-collision", email: "same@example.com", emailVerified: true }),
    existingSpecialistSubjectForEmail: "move-existing",
  }, ENV);
  assert.equal(collision.status, 403);
  assert.equal(collision.body.reason, "proof_required");
  assert.equal(collision.body.accountOutcome, "proof_screen");
  assert.equal(collision.body.specialistSubject, null);
  assert.equal(collision.body.registrationRequired, false);
  assert.equal(collision.body.specialistLoginRequired, true);
  const opened = postSpecialistConsume(signed({ jti: "jti-new", email: "same@example.com", emailVerified: true }), ENV);
  assert.equal(opened.status, 200);
  assert.match(String(opened.body.specialistSubject), /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(opened.body.provisionOrder, "user_then_link");
  assert.notEqual(opened.body.specialistSubject, "new:central-a");
  assert.notEqual(opened.body.specialistSubject, "move-existing");
  assert.equal(opened.body.registrationRequired, false);
  assert.equal(opened.body.specialistLoginRequired, false);
  assert.equal(opened.body.accountOutcome, "new_specialist_account");
  assert.equal(opened.body.emailLookup, "refused");
  assert.equal(opened.body.appMetadata && (opened.body.appMetadata as { session_generation: number }).session_generation, 0);
  const accessWindow = Number(opened.body.moveAccessExpiresAt) - NOW;
  assert.ok(accessWindow <= MOVE_ACCESS_JWT_MAX_SECONDS * 1000);
  assert.equal(postSpecialistConsume(signed({ jti: "jti-new", email: "same@example.com", emailVerified: true }), ENV).body.reason, "replayed");
  assert.equal(postSpecialistConsume(signed({ jti: "jti-prod", email: "same@example.com", emailVerified: true }), { VERCEL_ENV: "production", MTH_SPECIALIST_IDENTITY_SYNTHETIC: "local-test" }).status, 404);
});

test("central sign-out refuses the next session before the signed pass expires", () => {
  resetSyntheticMoveIdentity();
  const opened = postSpecialistConsume(signed({ jti: "jti-open", email: "new@example.com", emailVerified: true }), ENV);
  assert.equal(opened.status, 200);
  const sessionId = String(opened.body.sessionId);
  assert.equal(specialistSession(sessionId, NOW + 2_000).ok, true);
  const revoke = signed({
    jti: "jti-revoke",
    purpose: "move.session:revoke",
    unlink: false,
    exp: NOW + 60_000,
    centralExp: NOW + 60_000,
  });
  assert.equal(postSpecialistSessionRevoke({ ...revoke, now: NOW + 2_000 }, ENV).status, 200);
  assert.deepEqual(specialistSession(sessionId, NOW + 2_000), { ok: false, reason: "revoked" });
  assert.ok(NOW + 60 * 60 * 1000 > NOW + 2_000);
  const again = postSpecialistConsume(signed({ jti: "jti-next", email: "new@example.com", emailVerified: true }), ENV);
  assert.equal(again.status, 403);
  assert.equal(again.body.reason, "signed_out");
  const fresh = postSpecialistConsume({
    ...signed({ jti: "jti-fresh", email: "new@example.com", emailVerified: true }),
    freshCentralSignIn: true,
  }, ENV);
  assert.equal(fresh.status, 200);
  assert.equal(fresh.body.specialistSubject, opened.body.specialistSubject);
  assert.match(String(fresh.body.specialistSubject), /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(fresh.body.sessionGeneration, 1);
  assert.equal(specialistSession(sessionId, NOW + 2_000).ok, false);
});

test("unlink blocks a later session and a verified link is not replaced by email", () => {
  resetSyntheticMoveIdentity();
  rememberVerifiedLink("central-b", "move-b");
  const opened = postSpecialistConsume({
    ...signed({ sub: "central-b", jti: "jti-b", email: "same@example.com", emailVerified: true }),
    existingSpecialistSubjectForEmail: "move-other",
  }, ENV);
  assert.equal(opened.body.specialistSubject, "move-b");
  assert.equal(opened.body.accountOutcome, "linked");
  const unlink = signed({
    sub: "central-b",
    jti: "jti-unlink",
    purpose: "move.session:revoke",
    unlink: true,
    exp: NOW + 60_000,
    centralExp: NOW + 60_000,
  });
  postSpecialistSessionRevoke(unlink, ENV);
  const blocked = postSpecialistConsume({
    ...signed({ sub: "central-b", jti: "jti-after", email: "same@example.com", emailVerified: true }),
    freshCentralSignIn: true,
    existingSpecialistSubjectForEmail: "move-other",
  }, ENV);
  assert.equal(blocked.body.reason, "revoked");
  assert.notEqual(blocked.body.specialistSubject, "move-other");
});
