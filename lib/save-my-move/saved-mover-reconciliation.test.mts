import assert from "node:assert/strict";
import test from "node:test";
import { applySlugRead, reconcileSavedMovers } from "./saved-mover-reconciliation.ts";

const deviceA = ["kept", "removed-on-other-device"];
const accountAfterUnsave = ["kept"];

test("a stale device slug does not rejoin the account saved set", () => {
  const layers = reconcileSavedMovers({
    accountSlugs: accountAfterUnsave,
    deviceSlugs: deviceA,
  });
  assert.deepEqual(layers.savedControlSlugs, ["kept"]);
  assert.deepEqual(layers.deviceOnlySlugs, ["removed-on-other-device"]);
  assert.equal(layers.accountAuthoritative, true);
});

test("an empty account is real and still keeps device-only research", () => {
  const layers = reconcileSavedMovers({ accountSlugs: [], deviceSlugs: ["guest-only"] });
  assert.deepEqual(layers.savedControlSlugs, []);
  assert.deepEqual(layers.deviceOnlySlugs, ["guest-only"]);
});

test("a failed account read does not become a zero account", () => {
  const layers = reconcileSavedMovers({ accountSlugs: null, deviceSlugs: ["local"] });
  assert.equal(layers.accountAuthoritative, false);
  assert.deepEqual(layers.savedControlSlugs, ["local"]);
});

test("an older account read cannot restore a slug removed on this device", () => {
  const removed = applySlugRead({
    generation: 2,
    appliedGeneration: 1,
    accountSlugs: ["kept"],
    deviceSlugs: ["kept", "removed-on-other-device"],
  });
  assert.equal(removed.ignored, false);
  if (removed.ignored) return;
  const stale = applySlugRead({
    generation: 1,
    appliedGeneration: removed.appliedGeneration,
    accountSlugs: ["kept", "removed-on-other-device"],
    deviceSlugs: ["kept", "removed-on-other-device"],
  });
  assert.deepEqual(stale, { ignored: true });
  assert.deepEqual(removed.layers.savedControlSlugs, ["kept"]);
});

test("the same slug is not counted in both layers", () => {
  const layers = reconcileSavedMovers({
    accountSlugs: ["same", "same"],
    deviceSlugs: ["same", "only-here"],
  });
  assert.deepEqual(layers.accountSlugs, ["same"]);
  assert.deepEqual(layers.deviceOnlySlugs, ["only-here"]);
});
