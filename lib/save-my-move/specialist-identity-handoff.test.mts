import assert from "node:assert/strict";
import { createHash, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import { HANDOFF_ERROR_COPY, handoffErrorCopy } from "./handoff-error-copy.ts";
import {
  PRODUCTION_ASK_ISSUER,
  PRODUCTION_MOVE_AUDIENCE,
  type ProductionConsumePorts,
} from "./specialist-identity-production.ts";
import type { ConsumeSessionIssuePorts } from "./specialist-identity-session.ts";
import {
  ASK_HANDOFF_ORIGIN,
  ASK_MINT_URL,
  HANDOFF_NONCE_COOKIE,
  arriveSpecialistHandoff,
  beginSpecialistHandoff,
  handoffNonceHash,
  hashesEqual,
} from "./specialist-identity-handoff.ts";

const NOW = 1_700_000_000_000;
const COOKIE = "cookie-value";
const MOVE_USER = "11111111-1111-4111-8111-111111111111";
const AUTH_COOKIE = "sb-jhjztnisugdsuliriajp-auth-token";

function pair() {
  const generated = generateKeyPairSync("ed25519");
  return {
    privatePkcs8: generated.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
    publicSpki: generated.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
  };
}

function signed(privatePkcs8: string, overrides: Record<string, unknown> = {}) {
  const claims = {
    aud: PRODUCTION_MOVE_AUDIENCE,
    centralExp: NOW + 60 * 60 * 1000,
    contract: "mth-specialist-identity/1",
    email: "person@example.com",
    emailVerified: true,
    exp: NOW + 60_000,
    iat: NOW,
    iss: PRODUCTION_ASK_ISSUER,
    jti: "jti-handoff",
    keyId: "mth-specialist-identity/1",
    nonceHash: createHash("sha256").update(COOKIE).digest("hex"),
    purpose: "move.workspace:continue",
    sub: "ask-subject",
    unlink: false,
    ...overrides,
  };
  const body = JSON.stringify(claims);
  const key = createPrivateKey({
    key: Buffer.from(privatePkcs8, "base64"),
    format: "der",
    type: "pkcs8",
  });
  return {
    assertion: body,
    signature: sign(null, Buffer.from(body), key).toString("base64"),
  };
}

function ports(): ProductionConsumePorts & { seen: string[] } {
  const seen: string[] = [];
  let linked = true;
  return {
    seen,
    async tombstoneDecision() {
      return "clear";
    },
    async linkRevocation() {
      return linked ? "clear" : "absent";
    },
    async matchingMoveAccount() {
      return "absent";
    },
    async provisionFirstAccount() {
      linked = true;
      return "ready";
    },
    async consumeJti(_askSub: string, jti: string) {
      if (seen.includes(jti)) return "replay";
      seen.push(jti);
      return "new";
    },
  };
}

function sessionPorts(): ConsumeSessionIssuePorts {
  return {
    async loadActiveLink() {
      return {
        ok: true,
        link: {
          moveUserId: MOVE_USER,
          sessionGeneration: 0,
          appMetadata: { session_generation: 0 },
        },
      };
    },
    async writeAppMetadata() {
      return "ok";
    },
    async mintAndVerify(input) {
      return {
        ok: true,
        cookies: [{ name: AUTH_COOKIE, value: "signed-jwt" }],
        userId: input.moveUserId,
        sessionGeneration: input.sessionGeneration,
      };
    },
  };
}

function enabled(publicSpki: string, extra: Record<string, string | undefined> = {}) {
  return {
    MOVE_ASK_ONE_CLICK_ENABLED: "true",
    MY_TRUSTHUB_SPECIALIST_HANDOFF_ENABLED: "true",
    MTH_SPECIALIST_IDENTITY_VERIFY_KEY: publicSpki,
    ...extra,
  };
}

function arriveRequest(input: {
  assertion: string;
  signature?: string | null;
  nonce: string;
  cookie?: string | null;
  origin?: string | null;
}) {
  const headers = new Headers({ "content-type": "application/x-www-form-urlencoded" });
  if (input.origin !== null) headers.set("origin", input.origin ?? ASK_HANDOFF_ORIGIN);
  if (input.cookie) headers.set("cookie", `${HANDOFF_NONCE_COOKIE}=${input.cookie}`);
  const body = new URLSearchParams({
    assertion: input.assertion,
    nonce: input.nonce,
  });
  if (input.signature) body.set("signature", input.signature);
  return new Request("https://www.movetrusthub.com/api/specialist-identity/arrive", {
    method: "POST",
    headers,
    body,
  });
}

function nonceCleared(cookies: Array<{ name: string; value: string; options?: Record<string, unknown> }>) {
  const cleared = cookies.find((cookie) => cookie.name === HANDOFF_NONCE_COOKIE);
  assert.equal(cleared?.value, "");
  assert.equal(cleared?.options?.maxAge, 0);
  assert.equal(cleared?.options?.httpOnly, true);
  assert.equal(cleared?.options?.secure, true);
  assert.equal(cleared?.options?.sameSite, "none");
  assert.equal(cleared?.options?.path, "/");
  assert.equal(cleared?.options?.domain, undefined);
}

function sessionCookies(cookies: Array<{ name: string; value: string }>) {
  return cookies.filter((cookie) => cookie.name.startsWith("sb-") && cookie.value.length > 0);
}

test("begin stays closed unless the one-click flag is exactly true", () => {
  const keys = pair();
  const linkingOn = {
    MY_TRUSTHUB_SPECIALIST_HANDOFF_ENABLED: "true",
    MTH_SPECIALIST_IDENTITY_VERIFY_KEY: keys.publicSpki,
  };
  for (const flag of [undefined, "TRUE", "1", "false"] as const) {
    const env: Record<string, string | undefined> = { ...linkingOn };
    if (flag !== undefined) env.MOVE_ASK_ONE_CLICK_ENABLED = flag;
    const disabled = beginSpecialistHandoff({
      requestUrl: "https://www.movetrusthub.com/api/specialist-identity/begin?return=ask",
      env,
      nonce: "should-not-be-used",
    });
    assert.equal(disabled.status, 303);
    assert.match(disabled.location, /\/my-move\/handoff-error\?reason=linking_disabled$/);
    assert.equal(disabled.cookies.length, 0);
    assert.equal(disabled.location.includes("should-not-be-used"), false);
    assert.equal(disabled.location.includes("specialist-continue/mint"), false);
    assert.equal(disabled.headers["Cache-Control"], "no-store");
    assert.equal(disabled.headers["Referrer-Policy"], "no-referrer");
    assert.equal(disabled.headers["X-Robots-Tag"], "noindex");
  }

  const wrongReturn = beginSpecialistHandoff({
    requestUrl: "https://www.movetrusthub.com/api/specialist-identity/begin",
    env: enabled(keys.publicSpki),
    nonce: "should-not-be-used",
  });
  assert.match(wrongReturn.location, /reason=claims_rejected$/);
  assert.equal(wrongReturn.cookies.length, 0);

  const linkingOff = beginSpecialistHandoff({
    requestUrl: "https://www.movetrusthub.com/api/specialist-identity/begin?return=ask",
    env: {
      MOVE_ASK_ONE_CLICK_ENABLED: "true",
      MTH_SPECIALIST_IDENTITY_VERIFY_KEY: keys.publicSpki,
    },
    nonce: "should-not-be-used",
  });
  assert.match(linkingOff.location, /reason=linking_disabled$/);
  assert.equal(linkingOff.cookies.length, 0);

  for (const verifyKey of [undefined, "", "   ", "not-a-key"] as const) {
    const unconfigured = beginSpecialistHandoff({
      requestUrl: "https://www.movetrusthub.com/api/specialist-identity/begin?return=ask",
      env: {
        MOVE_ASK_ONE_CLICK_ENABLED: "true",
        MY_TRUSTHUB_SPECIALIST_HANDOFF_ENABLED: "true",
        MTH_SPECIALIST_IDENTITY_VERIFY_KEY: verifyKey,
      },
      nonce: "should-not-be-used",
    });
    assert.equal(unconfigured.status, 303);
    assert.match(unconfigured.location, /\/my-move\/handoff-error\?reason=linking_unconfigured$/);
    assert.equal(unconfigured.cookies.length, 0);
    assert.equal(unconfigured.location.includes("should-not-be-used"), false);
  }
});

test("begin stores only the nonce hash and sends the raw nonce to Ask", () => {
  const nonce = "handoff-nonce-value-for-begin-test-0001";
  const keys = pair();
  const started = beginSpecialistHandoff({
    requestUrl: "https://www.movetrusthub.com/api/specialist-identity/begin?return=ask",
    env: enabled(keys.publicSpki),
    nonce,
  });
  const mint = new URL(started.location);
  assert.equal(`${mint.origin}${mint.pathname}`, ASK_MINT_URL);
  assert.equal(mint.searchParams.get("hub"), "move");
  assert.equal(mint.searchParams.get("nonce"), nonce);
  assert.equal(started.cookies.length, 1);
  assert.equal(started.cookies[0]?.name, HANDOFF_NONCE_COOKIE);
  assert.equal(started.cookies[0]?.value, handoffNonceHash(nonce));
  assert.notEqual(started.cookies[0]?.value, nonce);
  assert.equal(started.cookies[0]?.options?.httpOnly, true);
  assert.equal(started.cookies[0]?.options?.secure, true);
  assert.equal(started.cookies[0]?.options?.sameSite, "none");
  assert.equal(started.cookies[0]?.options?.path, "/");
  assert.equal(started.cookies[0]?.options?.maxAge, 120);
  assert.equal(started.cookies[0]?.options?.domain, undefined);
  assert.equal(started.headers["Referrer-Policy"], "no-referrer");
  assert.equal(hashesEqual(handoffNonceHash(nonce), handoffNonceHash(nonce)), true);
  assert.equal(hashesEqual(handoffNonceHash(nonce), handoffNonceHash("other")), false);
});

test("arrive accepts the Ask JSON assertion field and lands on /my-move", async () => {
  const keys = pair();
  const env = enabled(keys.publicSpki);
  const minted = signed(keys.privatePkcs8, { nonceHash: handoffNonceHash(COOKIE), jti: "jti-json-field" });
  const packed = JSON.stringify({ assertion: minted.assertion, signature: minted.signature });
  const arrived = await arriveSpecialistHandoff({
    request: arriveRequest({
      assertion: packed,
      nonce: COOKIE,
      cookie: handoffNonceHash(COOKIE),
    }),
    env,
    consumePorts: ports(),
    sessionPorts: sessionPorts(),
    nowMs: NOW,
  });
  assert.equal(arrived.reason, null);
  assert.equal(arrived.status, 303);
  assert.equal(new URL(arrived.location).pathname, "/my-move");
  nonceCleared(arrived.cookies);
  assert.equal(sessionCookies(arrived.cookies).some((cookie) => cookie.name === AUTH_COOKIE && cookie.value === "signed-jwt"), true);
  assert.equal(arrived.headers["Cache-Control"], "no-store");
  assert.equal(arrived.headers["X-Robots-Tag"], "noindex");
});

test("arrive rejects a foreign origin, a forged nonce, and a replayed assertion", async () => {
  const keys = pair();
  const env = enabled(keys.publicSpki);
  const base = signed(keys.privatePkcs8, { nonceHash: handoffNonceHash(COOKIE) });
  const origins = [
    null,
    "null",
    "http://www.asktrusthub.com",
    "https://asktrusthub.com",
    "https://www.asktrusthub.com/",
    "https://www.asktrusthub.com.evil.example",
    "https://evil.example",
    "https://www.contractortrusthub.com",
    "https://www.insurancetrusthub.com",
    "https://www.lendertrusthub.com",
  ];
  for (const origin of origins) {
    const rejected = await arriveSpecialistHandoff({
      request: arriveRequest({
        assertion: base.assertion,
        signature: base.signature,
        nonce: COOKIE,
        cookie: handoffNonceHash(COOKIE),
        origin,
      }),
      env,
      consumePorts: ports(),
      sessionPorts: sessionPorts(),
      nowMs: NOW,
    });
    assert.equal(rejected.reason, "origin_rejected", String(origin));
    nonceCleared(rejected.cookies);
    assert.equal(sessionCookies(rejected.cookies).length, 0);
  }

  const forged = await arriveSpecialistHandoff({
    request: arriveRequest({
      assertion: base.assertion,
      signature: base.signature,
      nonce: COOKIE,
      cookie: handoffNonceHash("forged-nonce"),
    }),
    env,
    consumePorts: ports(),
    sessionPorts: sessionPorts(),
    nowMs: NOW,
  });
  assert.equal(forged.reason, "cookie_mismatch");
  nonceCleared(forged.cookies);
  assert.equal(sessionCookies(forged.cookies).length, 0);

  const replayStore = ports();
  const replayAssertion = signed(keys.privatePkcs8, {
    jti: "jti-arrive-replay",
    nonceHash: handoffNonceHash(COOKIE),
  });
  const first = await arriveSpecialistHandoff({
    request: arriveRequest({
      assertion: JSON.stringify(replayAssertion),
      nonce: COOKIE,
      cookie: handoffNonceHash(COOKIE),
    }),
    env,
    consumePorts: replayStore,
    sessionPorts: sessionPorts(),
    nowMs: NOW,
  });
  assert.equal(first.reason, null);
  assert.equal(new URL(first.location).pathname, "/my-move");
  assert.equal(sessionCookies(first.cookies).some((cookie) => cookie.value === "signed-jwt"), true);
  const replay = await arriveSpecialistHandoff({
    request: arriveRequest({
      assertion: JSON.stringify(replayAssertion),
      nonce: COOKIE,
      cookie: handoffNonceHash(COOKIE),
    }),
    env,
    consumePorts: replayStore,
    sessionPorts: sessionPorts(),
    nowMs: NOW,
  });
  assert.equal(replay.reason, "replayed");
  nonceCleared(replay.cookies);
  assert.equal(sessionCookies(replay.cookies).length, 0);
});

test("arrive refuses a contractor or insurance assertion", async () => {
  const keys = pair();
  const env = enabled(keys.publicSpki);
  for (const overrides of [
    { jti: "jti-contractor", aud: "https://www.contractortrusthub.com", purpose: "contractor.workspace:continue" },
    { jti: "jti-insurance", aud: "https://www.insurancetrusthub.com", purpose: "insurance.workspace:continue" },
  ]) {
    const foreign = signed(keys.privatePkcs8, { ...overrides, nonceHash: handoffNonceHash(COOKIE) });
    const rejected = await arriveSpecialistHandoff({
      request: arriveRequest({
        assertion: JSON.stringify(foreign),
        nonce: COOKIE,
        cookie: handoffNonceHash(COOKIE),
      }),
      env,
      consumePorts: ports(),
      sessionPorts: sessionPorts(),
      nowMs: NOW,
    });
    assert.equal(rejected.reason, "claims_rejected");
    nonceCleared(rejected.cookies);
    assert.equal(sessionCookies(rejected.cookies).length, 0);
    assert.equal(new URL(rejected.location).pathname, "/my-move/handoff-error");
  }
});

test("arrive flags-off and a missing verify key fail closed with no session", async () => {
  const keys = pair();
  const assertion = signed(keys.privatePkcs8, { nonceHash: handoffNonceHash(COOKIE) });
  const request = () => arriveRequest({
    assertion: JSON.stringify(assertion),
    nonce: COOKIE,
    cookie: handoffNonceHash(COOKIE),
  });
  for (const flag of [undefined, "TRUE", "1", "false"] as const) {
    const env: Record<string, string | undefined> = {
      MY_TRUSTHUB_SPECIALIST_HANDOFF_ENABLED: "true",
      MTH_SPECIALIST_IDENTITY_VERIFY_KEY: keys.publicSpki,
    };
    if (flag !== undefined) env.MOVE_ASK_ONE_CLICK_ENABLED = flag;
    const disabled = await arriveSpecialistHandoff({
      request: request(),
      env,
      consumePorts: ports(),
      sessionPorts: sessionPorts(),
      nowMs: NOW,
    });
    assert.equal(disabled.reason, "linking_disabled", String(flag));
    nonceCleared(disabled.cookies);
    assert.equal(sessionCookies(disabled.cookies).length, 0);
  }

  const unconfigured = await arriveSpecialistHandoff({
    request: request(),
    env: {
      MOVE_ASK_ONE_CLICK_ENABLED: "true",
      MY_TRUSTHUB_SPECIALIST_HANDOFF_ENABLED: "true",
    },
    consumePorts: ports(),
    sessionPorts: sessionPorts(),
    nowMs: NOW,
  });
  assert.equal(unconfigured.reason, "linking_unconfigured");
  nonceCleared(unconfigured.cookies);
  assert.equal(sessionCookies(unconfigured.cookies).length, 0);

  const blocked = await arriveSpecialistHandoff({
    request: arriveRequest({
      assertion: JSON.stringify(assertion),
      nonce: COOKIE,
      cookie: handoffNonceHash(COOKIE),
      origin: "https://preview.example",
    }),
    env: enabled(keys.publicSpki, {
      NODE_ENV: "production",
      MOVE_ASK_ONE_CLICK_TEST_ORIGIN: "https://preview.example",
    }),
    consumePorts: ports(),
    sessionPorts: sessionPorts(),
    nowMs: NOW,
  });
  assert.equal(blocked.reason, "origin_rejected");
  assert.equal(sessionCookies(blocked.cookies).length, 0);

  const vercelBlocked = await arriveSpecialistHandoff({
    request: arriveRequest({
      assertion: JSON.stringify(assertion),
      nonce: COOKIE,
      cookie: handoffNonceHash(COOKIE),
      origin: "https://preview.example",
    }),
    env: enabled(keys.publicSpki, {
      VERCEL_ENV: "production",
      MOVE_ASK_ONE_CLICK_TEST_ORIGIN: "https://preview.example",
    }),
    consumePorts: ports(),
    sessionPorts: sessionPorts(),
    nowMs: NOW,
  });
  assert.equal(vercelBlocked.reason, "origin_rejected");

  const allowed = await arriveSpecialistHandoff({
    request: arriveRequest({
      assertion: JSON.stringify(signed(keys.privatePkcs8, {
        jti: "jti-test-origin",
        nonceHash: handoffNonceHash(COOKIE),
      })),
      nonce: COOKIE,
      cookie: handoffNonceHash(COOKIE),
      origin: "https://preview.example",
    }),
    env: enabled(keys.publicSpki, {
      MOVE_ASK_ONE_CLICK_TEST_ORIGIN: "https://preview.example",
    }),
    consumePorts: ports(),
    sessionPorts: sessionPorts(),
    nowMs: NOW,
  });
  assert.equal(allowed.reason, null);
  assert.equal(new URL(allowed.location).pathname, "/my-move");
});

test("handoff error copy falls back for inherited keys and does not name secrets", () => {
  for (const reason of ["cookie_missing", "cookie_mismatch", "expired", "browser_mismatch", "origin_rejected", "replayed"]) {
    const copy = handoffErrorCopy(reason);
    assert.match(copy.body, /Start again from Ask Trust Hub's My TrustHub menu/);
    assert.equal(/nonce|cookie|assertion|signature/i.test(`${copy.title} ${copy.body}`), false);
  }
  for (const [reason, copy] of Object.entries(HANDOFF_ERROR_COPY)) {
    assert.equal(/nonce|cookie|assertion|signature/i.test(`${copy.title} ${copy.body}`), false, reason);
  }
  const fallback = handoffErrorCopy(null);
  for (const reason of ["__proto__", "constructor", "toString"]) {
    const inherited = handoffErrorCopy(reason);
    assert.equal(inherited.title, fallback.title, reason);
    assert.equal(inherited.body, fallback.body, reason);
  }
  const handoffSource = readFileSync(new URL("./specialist-identity-handoff.ts", import.meta.url), "utf8");
  const beginRoute = readFileSync(new URL("../../app/api/specialist-identity/begin/route.ts", import.meta.url), "utf8");
  const arriveRoute = readFileSync(new URL("../../app/api/specialist-identity/arrive/route.ts", import.meta.url), "utf8");
  const errorPage = readFileSync(new URL("../../app/(move)/my-move/handoff-error/page.tsx", import.meta.url), "utf8");
  const copySource = readFileSync(new URL("./handoff-error-copy.ts", import.meta.url), "utf8");
  assert.equal(handoffSource.includes("timingSafeEqual"), true);
  assert.equal(handoffSource.includes("console."), false);
  assert.equal(beginRoute.includes("beginSpecialistHandoff"), true);
  assert.equal(beginRoute.includes('runtime = "nodejs"'), true);
  assert.equal(beginRoute.includes('dynamic = "force-dynamic"'), true);
  assert.equal(arriveRoute.includes("arriveSpecialistHandoff"), true);
  assert.equal(arriveRoute.includes("console."), false);
  assert.equal(errorPage.includes("Open My TrustHub on Ask Trust Hub"), true);
  assert.equal(errorPage.includes("https://www.asktrusthub.com/my"), false);
  assert.equal(errorPage.includes('href="/my-move"'), true);
  assert.equal(errorPage.includes("Sign in to Move Trust Hub"), true);
  assert.equal(errorPage.includes("noindex") || errorPage.includes("index: false"), true);
  assert.equal(copySource.includes("Object.hasOwn"), true);
});
