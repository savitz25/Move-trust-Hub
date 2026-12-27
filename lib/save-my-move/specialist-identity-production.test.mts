import assert from "node:assert/strict";
import { createHash, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";

import {
  PRODUCTION_ASK_ISSUER,
  PRODUCTION_MOVE_AUDIENCE,
  productionLinkingStatus,
  redeemProductionSpecialistAssertion,
  type ProductionConsumePorts,
} from "./specialist-identity-production.ts";

const NOW = 1_700_000_000_000;
const COOKIE = "cookie-value";

function pair() {
  const generated = generateKeyPairSync("ed25519");
  return {
    privatePkcs8: generated.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
    publicSpki: generated.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
  };
}

function nonceHash(cookie: string): string {
  return createHash("sha256").update(cookie).digest("hex");
}

function signed(publicSpki: string, privatePkcs8: string, overrides: Record<string, unknown> = {}) {
  const claims = {
    aud: PRODUCTION_MOVE_AUDIENCE,
    centralExp: NOW + 60 * 60 * 1000,
    contract: "mth-specialist-identity/1",
    email: "person@example.com",
    emailVerified: true,
    exp: NOW + 60_000,
    iat: NOW,
    iss: PRODUCTION_ASK_ISSUER,
    jti: "jti-real",
    keyId: "mth-specialist-identity/1",
    nonceHash: nonceHash(COOKIE),
    purpose: "move.workspace:continue",
    sub: "ask-subject",
    unlink: false,
    ...overrides,
  };
  const body = JSON.stringify(claims);
  const key = createPrivateKey({ key: Buffer.from(privatePkcs8, "base64"), format: "der", type: "pkcs8" });
  return {
    assertion: body,
    signature: sign(null, Buffer.from(body), key).toString("base64"),
    nonceCookie: COOKIE,
  };
}

function ports(seed?: { tombstone?: "clear" | "replay" | "error"; link?: "clear" | "revoked" | "error" }): ProductionConsumePorts & { seen: string[] } {
  const seen: string[] = [];
  return {
    seen,
    async tombstoneDecision() {
      return seed?.tombstone ?? "clear";
    },
    async linkRevocation() {
      return seed?.link ?? "clear";
    },
    async consumeJti(_askSub, jti) {
      if (seen.includes(jti)) return "replay";
      seen.push(jti);
      return "new";
    },
  };
}

function enabled(publicSpki: string) {
  return {
    MY_TRUSTHUB_SPECIALIST_HANDOFF_ENABLED: "true",
    MTH_SPECIALIST_IDENTITY_VERIFY_KEY: publicSpki,
  };
}

test("synthetic mode off with a real Ed25519 key redeems a production assertion", async () => {
  const keys = pair();
  const env = enabled(keys.publicSpki);
  assert.equal(productionLinkingStatus(env).ok, true);
  const store = ports();
  const result = await redeemProductionSpecialistAssertion(signed(keys.publicSpki, keys.privatePkcs8), env, store, NOW);
  assert.equal(result.status, 200);
  assert.equal(result.body.redeemed, true);
  assert.equal(result.body.askSub, "ask-subject");
  assert.deepEqual(store.seen, ["jti-real"]);
  const production = await redeemProductionSpecialistAssertion(
    signed(keys.publicSpki, keys.privatePkcs8, { jti: "jti-prod" }),
    { ...env, VERCEL_ENV: "production" },
    ports(),
    NOW,
  );
  assert.equal(production.status, 200);
  assert.notEqual(production.body.reason, "synthetic_disabled");
});

test("synthetic mode off fails closed when the linking flag or verification key is missing", async () => {
  const keys = pair();
  const store = ports();
  const missingFlag = await redeemProductionSpecialistAssertion(
    signed(keys.publicSpki, keys.privatePkcs8),
    { MTH_SPECIALIST_IDENTITY_VERIFY_KEY: keys.publicSpki },
    store,
    NOW,
  );
  assert.equal(missingFlag.status, 404);
  assert.equal(missingFlag.body.reason, "linking_disabled");
  const missingKey = await redeemProductionSpecialistAssertion(
    signed(keys.publicSpki, keys.privatePkcs8),
    { MY_TRUSTHUB_SPECIALIST_HANDOFF_ENABLED: "true" },
    store,
    NOW,
  );
  assert.equal(missingKey.status, 503);
  assert.equal(missingKey.body.reason, "linking_unconfigured");
  const invalidKey = await redeemProductionSpecialistAssertion(
    signed(keys.publicSpki, keys.privatePkcs8),
    { MY_TRUSTHUB_SPECIALIST_HANDOFF_ENABLED: "true", MTH_SPECIALIST_IDENTITY_VERIFY_KEY: "not-a-key" },
    store,
    NOW,
  );
  assert.equal(invalidKey.status, 503);
  assert.equal(store.seen.length, 0);
});

test("a replayed jti or a revoked ask_sub is refused", async () => {
  const keys = pair();
  const env = enabled(keys.publicSpki);
  const assertion = signed(keys.publicSpki, keys.privatePkcs8);
  const store = ports();
  assert.equal((await redeemProductionSpecialistAssertion(assertion, env, store, NOW)).status, 200);
  const replay = await redeemProductionSpecialistAssertion(assertion, env, store, NOW);
  assert.equal(replay.status, 401);
  assert.equal(replay.body.reason, "replayed");
  const tombstoned = await redeemProductionSpecialistAssertion(
    signed(keys.publicSpki, keys.privatePkcs8, { jti: "jti-tombstone" }),
    env,
    ports({ tombstone: "replay" }),
    NOW,
  );
  assert.equal(tombstoned.status, 401);
  assert.equal(tombstoned.body.reason, "replayed");
  const revoked = await redeemProductionSpecialistAssertion(
    signed(keys.publicSpki, keys.privatePkcs8, { jti: "jti-revoked", sub: "revoked-subject" }),
    env,
    ports({ link: "revoked" }),
    NOW,
  );
  assert.equal(revoked.status, 401);
  assert.equal(revoked.body.reason, "revoked");
});
