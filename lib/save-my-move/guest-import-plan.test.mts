import assert from "node:assert/strict";
import test from "node:test";
import {
  commitSyntheticImport,
  commitUniqueAttemptName,
  comparisonAttemptName,
  inventoryAttemptName,
  planComparisonImport,
  planInventoryImport,
} from "./guest-import-plan.ts";

const attempt = "11111111-1111-4111-8111-111111111111";
const otherAttempt = "22222222-2222-4222-8222-222222222222";
const inventory = {
  inventory: [{ id: "box", name: "Box", volume: 2, quantity: 1 }],
  mode: "room",
  movePreset: null,
};

test("a retry of the same attempt reuses the row and a new attempt does not", () => {
  const row = {
    id: "inv-1",
    name: inventoryAttemptName(attempt),
    inventory: inventory.inventory,
    mode: "room",
    movePreset: null,
    attemptId: attempt,
  };
  assert.equal(planInventoryImport([row], inventory, attempt).action, "reuse");
  assert.equal(planInventoryImport([row], inventory, otherAttempt).action, "insert");
  assert.equal(planInventoryImport([row], { ...inventory, mode: "quick" }, attempt).action, "conflict");
});

test("the same contents under another name stay a separate inventory", () => {
  const named = {
    id: "mine",
    name: "Apartment",
    inventory: inventory.inventory,
    mode: "room",
    movePreset: null,
  };
  const legacy = {
    id: "legacy",
    name: "Imported from this device",
    inventory: inventory.inventory,
    mode: "room",
    movePreset: null,
  };
  assert.equal(planInventoryImport([named, legacy], inventory, attempt).action, "insert");
  assert.equal(planInventoryImport([named], inventory, "not-an-attempt").action, "rejected");
});

test("a full lookup page does not insert when the attempt row may be hidden", () => {
  const filler = Array.from({ length: 1000 }, (_, index) => ({
    id: `row-${index}`,
    name: "Apartment",
    inventory: [{ id: "other", name: "Other", volume: 1, quantity: 1 }],
    mode: "room",
    movePreset: null,
  }));
  assert.equal(planInventoryImport(filler, inventory, attempt).action, "incomplete");
});

test("comparison retry is the attempt id, not the mover list", () => {
  const row = {
    id: "cmp-1",
    name: comparisonAttemptName(attempt),
    companySlugs: ["a", "b"],
    attemptId: attempt,
  };
  assert.equal(planComparisonImport([row], ["b", "a"], attempt).action, "reuse");
  assert.equal(planComparisonImport([row], ["a", "b"], otherAttempt).action, "insert");
  assert.equal(planComparisonImport([row], ["a", "c"], attempt).action, "conflict");
});

test("a repeated or overlapping commit keeps one row for one attempt", () => {
  const input = { id: "row-1", userId: "user-a", attemptId: attempt, body: "same-body" };
  const first = commitSyntheticImport([], input);
  const retry = commitSyntheticImport(first.rows, input);
  const overlap = commitSyntheticImport(first.rows, { ...input, id: "row-2" });
  const intentional = commitSyntheticImport(retry.rows, {
    id: "row-3",
    userId: "user-a",
    attemptId: otherAttempt,
    body: "same-body",
  });
  const changed = commitSyntheticImport(first.rows, { ...input, body: "edited-body" });
  assert.equal(first.outcome, "inserted");
  assert.equal(retry.outcome, "reused");
  assert.equal(overlap.outcome, "reused");
  assert.equal(overlap.rows.length, 1);
  assert.equal(intentional.outcome, "inserted");
  assert.equal(intentional.rows.length, 2);
  assert.equal(changed.outcome, "conflict");
  assert.equal(changed.rows.length, 1);
  assert.equal(changed.rows[0].body, "same-body");
});

test("two concurrent attempt inserts collapse to one row and customer names stay separate", async () => {
  const shared: Array<{ id: string; userId: string; name: string }> = [];
  const attemptName = inventoryAttemptName(attempt);
  let sequence = 0;
  const request = async () => {
    const snapshot = shared.slice();
    await new Promise((resolve) => setImmediate(resolve));
    const decision = planInventoryImport(
      snapshot.map((row) => ({
        id: row.id,
        name: row.name,
        inventory: inventory.inventory,
        mode: inventory.mode,
        movePreset: inventory.movePreset,
      })),
      inventory,
      attempt,
    );
    assert.equal(decision.action, "insert");
    const applied = commitUniqueAttemptName(shared, {
      id: `row-${++sequence}`,
      userId: "user-a",
      name: attemptName,
    });
    shared.splice(0, shared.length, ...applied.rows);
  };
  await Promise.all([request(), request()]);
  assert.equal(shared.length, 1);
  const named = commitUniqueAttemptName(shared, { id: "apt-1", userId: "user-a", name: "Apartment" });
  const copy = commitUniqueAttemptName(named.rows, { id: "apt-2", userId: "user-a", name: "Apartment" });
  assert.equal(copy.rows.filter((row) => row.name === "Apartment").length, 2);
});
