import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { myMoveLandingPath } from "./one-click-arrival.ts";

const FIRST_ONE_CLICK = {
  mth_provision_ask_sub: "ask-subject",
  session_generation: 0,
};

test("a first-time one-click arrival lands on /my-move and skips create-password", () => {
  const landing = myMoveLandingPath({
    appMetadata: FIRST_ONE_CLICK,
    shouldOfferCreatePassword: true,
    nextPath: "/my-move",
  });
  assert.equal(landing, "/my-move");
  assert.equal(landing.includes("create-password"), false);
});

test("one-click keeps a validated My Move return and drops an unsafe or password destination", () => {
  const kept = myMoveLandingPath({
    appMetadata: { mth_federated: true },
    shouldOfferCreatePassword: true,
    nextPath: "/my-move?mth_return=https%3A%2F%2Fwww.asktrusthub.com%2Fmy",
  });
  assert.equal(kept.startsWith("/my-move?mth_return="), true);
  assert.equal(kept.includes("create-password"), false);

  const unsafe = myMoveLandingPath({
    appMetadata: { session_generation: "0" },
    shouldOfferCreatePassword: true,
    nextPath: "https://evil.example/my-move",
  });
  assert.equal(unsafe, "/my-move");

  const passwordScreen = myMoveLandingPath({
    appMetadata: FIRST_ONE_CLICK,
    shouldOfferCreatePassword: true,
    nextPath: "/my-move/create-password?next=%2Fmy-move",
  });
  assert.equal(passwordScreen, "/my-move");
});

test("a native first sign-in still stops on create-password", () => {
  const landing = myMoveLandingPath({
    appMetadata: {},
    shouldOfferCreatePassword: true,
    nextPath: "/my-move",
  });
  assert.equal(landing, "/my-move/create-password?next=%2Fmy-move");

  const missing = myMoveLandingPath({
    appMetadata: null,
    shouldOfferCreatePassword: true,
  });
  assert.equal(missing, "/my-move/create-password?next=%2Fmy-move");
});

test("the My Move page uses the one-click landing decision and the password page remains", () => {
  const page = readFileSync(new URL("../../app/(move)/my-move/page.tsx", import.meta.url), "utf8");
  const passwordPage = readFileSync(new URL("../../app/(move)/my-move/create-password/page.tsx", import.meta.url), "utf8");
  const settings = readFileSync(new URL("../../components/save-my-move/move-hq/settings-drawer.tsx", import.meta.url), "utf8");
  assert.equal(page.includes("myMoveLandingPath"), true);
  assert.equal(page.includes("landing.startsWith('/my-move/create-password')"), true);
  assert.equal(passwordPage.includes("MyMoveCreatePasswordForm"), true);
  assert.equal(settings.includes("MyMovePasswordManager"), true);
});
