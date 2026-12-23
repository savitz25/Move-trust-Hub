import assert from "node:assert/strict";
import test from "node:test";

import { adoptHiddenByCloudId, localPlansToInsert, mergeCloudIntoPlans, type SyncPlan } from "./plan-sync.ts";

function devicePlan(overrides: Partial<SyncPlan> = {}): SyncPlan {
  return {
    id: "local-1",
    name: "Device plan",
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T01:00:00.000Z",
    archived: false,
    plan: { fromPlace: { label: "Origin" }, inventory: [{ name: "Box" }], devicePlanId: "local-1" },
    readiness: 10,
    cloudId: "cloud-1",
    ...overrides,
  };
}

test("an equal or newer account timestamp does not replace the device plan", () => {
  const local = devicePlan();
  const merged = mergeCloudIntoPlans([local], [{
    id: "cloud-1",
    name: "Account copy",
    plan: { fromPlace: { label: "Replaced" }, inventory: [] },
    archived: false,
    created_at: "2026-12-20T00:00:00.000Z",
    updated_at: "2026-12-20T02:00:00.000Z",
  }]);
  assert.equal(merged.records.length, 1);
  assert.equal(merged.records[0].name, "Device plan");
  assert.equal((merged.records[0].plan.fromPlace as { label: string }).label, "Origin");
  assert.equal(merged.notices[0].reason, "account_timestamp_equal_or_newer");
});

test("a plan without a cloud id is inserted once and then skipped", () => {
  const local = devicePlan({ cloudId: null, owner: "guest", plan: { fromPlace: { label: "Origin" }, inventory: [{ name: "Box" }] } });
  const first = localPlansToInsert([local], []);
  assert.equal(first.length, 1);
  const second = localPlansToInsert([local], [{ id: "cloud-9", plan: { devicePlanId: "local-1" } }]);
  assert.equal(second.length, 0);
  const stamped = localPlansToInsert([devicePlan()], [{ id: "cloud-1", plan: {} }]);
  assert.equal(stamped.length, 0);
});

test("a plan that holds only quote checks is still uploaded", () => {
  const quoteOnly = devicePlan({
    cloudId: null,
    owner: "guest",
    plan: {
      fromPlace: null,
      inventory: [],
      quoteChecks: [{ id: "qc-only", savedAt: "2026-12-23T00:00:00.000Z", findingTitles: ["Deposit"] }],
    },
  });
  assert.equal(localPlansToInsert([quoteOnly], []).length, 1);
  const empty = devicePlan({
    cloudId: null,
    plan: { fromPlace: null, inventory: [], quoteChecks: [] },
  });
  assert.equal(localPlansToInsert([empty], []).length, 0);
});

test("a hidden legacy row is adopted only by the account that already has that cloud id", () => {
  const hidden = [{ id: "legacy", cloudId: "cloud-1" }, { id: "other", cloudId: "cloud-2" }];
  const adopted = adoptHiddenByCloudId(hidden, ["cloud-1"]);
  assert.deepEqual(adopted.adopt.map((row) => row.id), ["legacy"]);
  assert.deepEqual(adopted.remain.map((row) => row.id), ["other"]);
});
