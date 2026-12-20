import assert from "node:assert/strict";
import test from "node:test";

import {
  ACTIVE_PARTITION_KEY,
  CLASS_G_STORAGE_KEYS,
  HIDDEN_UNKNOWN_OWNER_KEY,
  clearAccountPartition,
  hideAccountResearchOnSignOut,
  isOpaqueAccountId,
  readActivePartition,
  storageKeyFor,
} from "./device-partition.ts";

test("account partitions use an opaque id and never an email", () => {
  const account = "11111111-1111-4111-8111-111111111111";
  assert.equal(isOpaqueAccountId(account), true);
  assert.equal(isOpaqueAccountId("person@example.test"), false);
  assert.equal(readActivePartition("person@example.test"), null);
  assert.equal(storageKeyFor("mth-local-saved-movers", "guest"), "mth-local-saved-movers");
  assert.equal(storageKeyFor("mth-local-saved-movers", account), `mth-local-saved-movers::acct:${account}`);
  assert.throws(() => storageKeyFor("mth-local-saved-movers", "person@example.test"), /partition_rejected/);
});

test("sign-out hides account research and leaves class G keys in place", () => {
  const removed: string[] = [];
  const kept = new Map<string, string>(CLASS_G_STORAGE_KEYS.map((key) => [key, "kept"]));
  kept.set(ACTIVE_PARTITION_KEY, "11111111-1111-4111-8111-111111111111");
  kept.set("mth-local-saved-movers::acct:11111111-1111-4111-8111-111111111111", "private");
  hideAccountResearchOnSignOut({
    removeItem(key) {
      removed.push(key);
      kept.delete(key);
    },
  });
  assert.deepEqual(removed, [ACTIVE_PARTITION_KEY]);
  for (const key of CLASS_G_STORAGE_KEYS) assert.equal(kept.get(key), "kept");
  assert.equal(kept.get("mth-local-saved-movers::acct:11111111-1111-4111-8111-111111111111"), "private");
  assert.equal(HIDDEN_UNKNOWN_OWNER_KEY.startsWith("mth-"), true);
});

test("account deletion clears only that account partition", () => {
  const account = "22222222-2222-4222-8222-222222222222";
  const other = "33333333-3333-4333-8333-333333333333";
  const removed: string[] = [];
  clearAccountPartition({ removeItem: (key) => removed.push(key) }, account, ["mth-local-saved-movers", "mth-my-move-plans-library-v1"]);
  assert.deepEqual(removed, [
    `mth-local-saved-movers::acct:${account}`,
    `mth-my-move-plans-library-v1::acct:${account}`,
  ]);
  assert.equal(removed.some((key) => key.includes(other)), false);
  assert.equal(removed.includes("mth-local-saved-movers"), false);
});
