import assert from "node:assert/strict";
import test from "node:test";
import { presentMoveAccountActivity } from "./account-activity.ts";

test("account counts stay labeled and a failed read is not zero", () => {
  const metrics = presentMoveAccountActivity({
    movers: 2,
    notes: 1,
    inventories: 0,
    comparisons: 3,
    plans: 4,
    reports: 1,
  });
  const movers = metrics.find((item) => item.id === "movers");
  const inventories = metrics.find((item) => item.id === "inventories");
  assert.equal(movers?.status, "counted");
  if (movers?.status === "counted") assert.equal(movers.value, 2);
  assert.equal(inventories?.status, "counted");
  if (inventories?.status === "counted") assert.equal(inventories.value, 0);
  const failed = presentMoveAccountActivity(null);
  for (const id of ["movers", "notes", "inventories", "comparisons", "plans", "reports"]) {
    const metric = failed.find((item) => item.id === id);
    assert.equal(metric?.status, "unavailable");
    if (metric?.status === "unavailable") assert.match(metric.reason, /not zero/);
  }
});

test("readiness, journey, and device research are never invented", () => {
  const metrics = presentMoveAccountActivity({
    movers: 1, notes: 0, inventories: 1, comparisons: 0, plans: 1, reports: 1,
  });
  for (const id of ["readiness", "journey", "device"]) {
    assert.equal(metrics.find((item) => item.id === id)?.status, "unavailable");
  }
  assert.equal(JSON.stringify(metrics).includes("private note body"), false);
});
