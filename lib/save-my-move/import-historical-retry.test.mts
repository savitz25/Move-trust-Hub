import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  combineImportCandidates,
  comparisonAttemptName,
  clearDurableImportAttempt,
  deviceImportFingerprint,
  durableImportAttemptId,
  inventoryAttemptName,
  isAttemptImportName,
  mergeDialogDisposition,
  ownsImportCandidate,
  planComparisonImport,
  planInventoryImport,
  recoverConflictedImportAttempt,
  recoverRacedImport,
  type AttemptStorage,
} from "./guest-import-plan.ts";

const attempt = "11111111-1111-4111-8111-111111111111";
const otherAttempt = "22222222-2222-4222-8222-222222222222";
const payload = {
  inventory: [{ id: "box", name: "Box", volume: 2, quantity: 1 }],
  mode: "room" as string | null,
  movePreset: null as string | null,
};
const otherPayload = {
  inventory: [{ id: "lamp", name: "Lamp", volume: 1, quantity: 1 }],
  mode: "room" as string | null,
  movePreset: null as string | null,
};

type Stored = {
  id: string;
  userId: string;
  name: string;
  attemptId: string | null;
  inventory: unknown;
  mode: string | null;
  movePreset: string | null;
};

type Indexes = { name: boolean; attempt: boolean };

class UniqueViolation extends Error {
  constructor() {
    super("duplicate key value violates unique constraint");
  }
}

function snapshot(rows: Stored[]): string {
  return JSON.stringify(rows);
}

function scopeFor(userId: string, attemptId: string, columnPresent: boolean) {
  return { userId, attemptId, attemptName: inventoryAttemptName(attemptId), columnPresent };
}

function visible(store: Stored[], userId: string, attemptId: string, columnPresent: boolean): Stored[] {
  const scope = scopeFor(userId, attemptId, columnPresent);
  return store.filter((row) => ownsImportCandidate(row, scope));
}

function plan(rows: Stored[], attemptId: string) {
  return planInventoryImport(rows.map((row) => ({
    id: row.id,
    name: row.name,
    inventory: row.inventory,
    mode: row.mode,
    movePreset: row.movePreset,
    attemptId: row.attemptId,
  })), payload, attemptId);
}

function insert(store: Stored[], row: Stored, indexes: Indexes) {
  if (indexes.attempt && row.attemptId && store.some((existing) => existing.userId === row.userId && existing.attemptId === row.attemptId)) {
    throw new UniqueViolation();
  }
  if (indexes.name && isAttemptImportName(row.name) && store.some((existing) => existing.userId === row.userId && existing.name === row.name)) {
    throw new UniqueViolation();
  }
  store.push(row);
}

function retry(store: Stored[], input: {
  userId: string;
  attemptId: string;
  columnPresent: boolean;
  indexes: Indexes;
  newId: string;
  hideOnFirstLookup?: boolean;
  forceUniqueViolation?: boolean;
}) {
  const before = snapshot(store);
  const seen = input.hideOnFirstLookup ? [] : visible(store, input.userId, input.attemptId, input.columnPresent);
  const decision = plan(seen, input.attemptId);
  if (decision.action === "reuse") {
    assert.equal(snapshot(store), before);
    return { status: "reused" as const, rowId: decision.rowId };
  }
  if (decision.action !== "insert") {
    assert.equal(snapshot(store), before);
    return { status: "conflict" as const, action: decision.action };
  }
  const draft: Stored = {
    id: input.newId,
    userId: input.userId,
    name: decision.name,
    attemptId: input.columnPresent ? input.attemptId : null,
    inventory: payload.inventory,
    mode: payload.mode,
    movePreset: payload.movePreset,
  };
  try {
    if (input.forceUniqueViolation) throw new UniqueViolation();
    insert(store, draft, input.indexes);
    return { status: "inserted" as const, rowId: draft.id };
  } catch (error) {
    if (!(error instanceof UniqueViolation)) throw error;
    const recovered = recoverRacedImport(plan(visible(store, input.userId, input.attemptId, input.columnPresent), input.attemptId));
    assert.equal(snapshot(store), before);
    if (recovered.outcome === "reuse") return { status: "reused" as const, rowId: recovered.rowId };
    if (recovered.outcome === "conflict") return { status: "conflict" as const, action: "conflict" as const };
    return { status: "failed" as const };
  }
}

function historical(id: string, userId: string, body = payload): Stored {
  return {
    id,
    userId,
    name: inventoryAttemptName(attempt),
    attemptId: null,
    inventory: body.inventory,
    mode: body.mode,
    movePreset: body.movePreset,
  };
}

test("import before the column existed is reused after the column exists", () => {
  const store = [historical("legacy-1", "owner")];
  const first = retry(store, { userId: "owner", attemptId: attempt, columnPresent: true, indexes: { name: true, attempt: true }, newId: "new-1" });
  assert.equal(first.status, "reused");
  assert.equal(first.rowId, "legacy-1");
  assert.equal(store.length, 1);
  assert.equal(store[0].attemptId, null);
  assert.equal(JSON.stringify(store[0].inventory), JSON.stringify(payload.inventory));
  const second = retry(store, { userId: "owner", attemptId: attempt, columnPresent: true, indexes: { name: true, attempt: true }, newId: "new-2" });
  assert.equal(second.status, "reused");
  assert.equal(store.length, 1);
});

test("a historical null attempt id is not backfilled or overwritten", () => {
  const store = [historical("legacy-1", "owner")];
  const result = retry(store, { userId: "owner", attemptId: attempt, columnPresent: true, indexes: { name: false, attempt: true }, newId: "new-1" });
  assert.equal(result.status, "reused");
  assert.equal(store[0].attemptId, null);
  assert.equal(store[0].name, inventoryAttemptName(attempt));
});

test("an existing non-null attempt id is reused without a second row", () => {
  const store: Stored[] = [{
    id: "saved-1",
    userId: "owner",
    name: "Renamed by the customer",
    attemptId: attempt,
    inventory: payload.inventory,
    mode: payload.mode,
    movePreset: payload.movePreset,
  }];
  const result = retry(store, { userId: "owner", attemptId: attempt, columnPresent: true, indexes: { name: true, attempt: true }, newId: "new-1" });
  assert.equal(result.status, "reused");
  assert.equal(result.rowId, "saved-1");
  assert.equal(store.length, 1);
  assert.equal(store[0].name, "Renamed by the customer");
});

test("the same attempt name with different contents conflicts and keeps both bodies", () => {
  const store = [historical("legacy-1", "owner", otherPayload)];
  const before = snapshot(store);
  const result = retry(store, { userId: "owner", attemptId: attempt, columnPresent: true, indexes: { name: true, attempt: true }, newId: "new-1" });
  assert.equal(result.status, "conflict");
  assert.equal(snapshot(store), before);
});

test("multiple historical matches are not adopted", () => {
  const store = [historical("legacy-1", "owner"), historical("legacy-2", "owner")];
  const before = snapshot(store);
  const result = retry(store, { userId: "owner", attemptId: attempt, columnPresent: true, indexes: { name: false, attempt: false }, newId: "new-1" });
  assert.equal(result.status, "conflict");
  assert.equal(snapshot(store), before);
});

test("another account with the same name and attempt id is not reused or changed", () => {
  const store = [historical("theirs", "other-owner")];
  const before = snapshot(store);
  assert.equal(ownsImportCandidate(store[0], scopeFor("owner", attempt, true)), false);
  const result = retry(store, { userId: "owner", attemptId: attempt, columnPresent: true, indexes: { name: true, attempt: true }, newId: "mine" });
  assert.equal(result.status, "inserted");
  assert.equal(store[0].id, "theirs");
  assert.equal(snapshot([store[0]]), before);
  assert.equal(store[1].userId, "owner");
  assert.equal(store.filter((row) => row.userId === "other-owner").length, 1);
});

test("a raced duplicate key reuses the committed row and does not insert another", () => {
  const store = [historical("legacy-1", "owner")];
  const result = retry(store, {
    userId: "owner",
    attemptId: attempt,
    columnPresent: true,
    indexes: { name: true, attempt: true },
    newId: "new-1",
    hideOnFirstLookup: true,
  });
  assert.equal(result.status, "reused");
  assert.equal(result.rowId, "legacy-1");
  assert.equal(store.length, 1);
});

test("two concurrent inserts collapse through the unique violation", () => {
  const store: Stored[] = [];
  const firstLook = plan(visible(store, "owner", attempt, true), attempt);
  const secondLook = plan(visible(store, "owner", attempt, true), attempt);
  assert.equal(firstLook.action, "insert");
  assert.equal(secondLook.action, "insert");
  insert(store, {
    id: "winner",
    userId: "owner",
    name: firstLook.action === "insert" ? firstLook.name : "",
    attemptId: attempt,
    inventory: payload.inventory,
    mode: payload.mode,
    movePreset: payload.movePreset,
  }, { name: true, attempt: true });
  assert.throws(() => insert(store, {
    id: "loser",
    userId: "owner",
    name: inventoryAttemptName(attempt),
    attemptId: attempt,
    inventory: payload.inventory,
    mode: payload.mode,
    movePreset: payload.movePreset,
  }, { name: true, attempt: true }), UniqueViolation);
  const recovered = recoverRacedImport(plan(visible(store, "owner", attempt, true), attempt));
  assert.equal(recovered.outcome, "reuse");
  assert.equal(recovered.outcome === "reuse" ? recovered.rowId : "", "winner");
  assert.equal(store.length, 1);
  assert.equal(store[0].inventory, payload.inventory);
});

test("the name index is optional: lookup still reuses a historical row when it is absent", () => {
  const store = [historical("legacy-1", "owner")];
  const withIndex = retry(store, { userId: "owner", attemptId: attempt, columnPresent: true, indexes: { name: true, attempt: false }, newId: "new-1" });
  assert.equal(withIndex.status, "reused");
  const withoutIndex = retry(store, { userId: "owner", attemptId: attempt, columnPresent: true, indexes: { name: false, attempt: false }, newId: "new-2" });
  assert.equal(withoutIndex.status, "reused");
  assert.equal(store.length, 1);
  const beforeColumn = [historical("legacy-2", "owner")];
  const legacy = retry(beforeColumn, { userId: "owner", attemptId: attempt, columnPresent: false, indexes: { name: false, attempt: false }, newId: "new-3" });
  assert.equal(legacy.status, "reused");
  assert.equal(beforeColumn.length, 1);
});

test("an unexplained unique violation keeps the stored rows and the device attempt", () => {
  const store: Stored[] = [];
  const before = snapshot(store);
  const blocked = retry(store, {
    userId: "owner",
    attemptId: attempt,
    columnPresent: true,
    indexes: { name: false, attempt: false },
    newId: "new-2",
    forceUniqueViolation: true,
  });
  assert.equal(blocked.status, "failed");
  assert.equal(snapshot(store), before);
  const storage = memoryStorage();
  const fingerprint = deviceImportFingerprint({ inventory: payload.inventory, compareSlugs: [] });
  durableImportAttemptId(storage, fingerprint, () => attempt);
  const disposition = mergeDialogDisposition({ dismissed: false, failed: true, result: null });
  assert.equal(disposition.toast, "unavailable");
  assert.equal(disposition.clearAttempt, false);
  assert.equal(disposition.clearDeviceResearch, false);
  assert.equal(storage.getItem("mth-guest-import-attempts-v1")?.includes(attempt), true);
});

test("a successful retry does not add a row or change the saved research", () => {
  const store: Stored[] = [];
  const created = retry(store, { userId: "owner", attemptId: attempt, columnPresent: true, indexes: { name: true, attempt: true }, newId: "saved-1" });
  assert.equal(created.status, "inserted");
  const before = snapshot(store);
  const again = retry(store, { userId: "owner", attemptId: attempt, columnPresent: true, indexes: { name: true, attempt: true }, newId: "saved-2" });
  assert.equal(again.status, "reused");
  assert.equal(again.rowId, "saved-1");
  assert.equal(snapshot(store), before);
  const unrelated = {
    id: "apt",
    userId: "owner",
    name: "Apartment",
    attemptId: null,
    inventory: otherPayload.inventory,
    mode: otherPayload.mode,
    movePreset: otherPayload.movePreset,
  };
  store.push(unrelated);
  const withNamed = retry(store, { userId: "owner", attemptId: otherAttempt, columnPresent: true, indexes: { name: true, attempt: true }, newId: "other-attempt" });
  assert.equal(withNamed.status, "inserted");
  assert.equal(store.find((row) => row.id === "apt")?.inventory, otherPayload.inventory);
  assert.equal(store.filter((row) => row.name === "Apartment").length, 1);
});

test("a customer name is not treated as a historical attempt", () => {
  const named: Stored = {
    id: "apt",
    userId: "owner",
    name: "Apartment",
    attemptId: null,
    inventory: payload.inventory,
    mode: payload.mode,
    movePreset: payload.movePreset,
  };
  assert.equal(ownsImportCandidate(named, scopeFor("owner", attempt, true)), false);
  const differentAttempt: Stored = {
    id: "other",
    userId: "owner",
    name: inventoryAttemptName(attempt),
    attemptId: otherAttempt,
    inventory: payload.inventory,
    mode: payload.mode,
    movePreset: payload.movePreset,
  };
  assert.equal(ownsImportCandidate(differentAttempt, scopeFor("owner", attempt, true)), false);
});

test("comparison historical null rows follow the same owner and attempt rules", () => {
  const slugs = ["beta", "alpha"];
  const row = {
    id: "cmp-1",
    userId: "owner",
    name: comparisonAttemptName(attempt),
    attemptId: null,
    companySlugs: ["alpha", "beta"],
  };
  assert.equal(ownsImportCandidate(row, {
    userId: "owner",
    attemptId: attempt,
    attemptName: comparisonAttemptName(attempt),
    columnPresent: true,
  }), true);
  assert.equal(planComparisonImport([{
    id: row.id,
    name: row.name,
    companySlugs: row.companySlugs,
    attemptId: null,
  }], slugs, attempt).action, "reuse");
  const otherOwner = planComparisonImport([], slugs, attempt);
  assert.equal(otherOwner.action, "insert");
});

test("normal import, conflict, cancellation, and unexpected failure use the typed result", () => {
  const saved = mergeDialogDisposition({ dismissed: false, failed: false, result: { ok: true } });
  assert.deepEqual(saved, { clearAttempt: true, clearDeviceResearch: true, toast: "saved" });
  const conflict = mergeDialogDisposition({
    dismissed: false,
    failed: false,
    result: { ok: false, reason: "import_attempt_conflict" },
  });
  assert.equal(conflict.toast, "conflict");
  assert.equal(conflict.clearDeviceResearch, false);
  assert.equal(conflict.clearAttempt, true);
  const storage = memoryStorage();
  const fingerprint = deviceImportFingerprint({ inventory: payload.inventory, compareSlugs: ["a"] });
  durableImportAttemptId(storage, fingerprint, () => attempt);
  const recovery = recoverConflictedImportAttempt(storage, fingerprint);
  assert.match(recovery.message, /device research is still here/);
  assert.equal(durableImportAttemptId(storage, fingerprint, () => otherAttempt), otherAttempt);
  const cancelled = mergeDialogDisposition({ dismissed: true, failed: false, result: null });
  assert.deepEqual(cancelled, { clearAttempt: false, clearDeviceResearch: false, toast: "none" });
  const failed = mergeDialogDisposition({
    dismissed: false,
    failed: true,
    result: { ok: false, reason: "import_attempt_conflict" },
  });
  assert.equal(failed.toast, "unavailable");
  assert.equal(failed.clearAttempt, false);
  assert.equal(failed.clearDeviceResearch, false);
});

test("a comparison conflict after committed inventory keeps the attempt and does not insert again", () => {
  const store: Stored[] = [];
  const storage = memoryStorage();
  const slugs = ["beta", "alpha"];
  const fingerprint = deviceImportFingerprint({ inventory: payload.inventory, compareSlugs: slugs });
  const attemptId = durableImportAttemptId(storage, fingerprint, () => attempt);
  assert.equal(attemptId, attempt);
  const created = retry(store, {
    userId: "owner",
    attemptId,
    columnPresent: true,
    indexes: { name: true, attempt: true },
    newId: "saved-1",
  });
  assert.equal(created.status, "inserted");
  assert.equal(created.rowId, "saved-1");
  const comparison = planComparisonImport([{
    id: "cmp-existing",
    name: comparisonAttemptName(attempt),
    companySlugs: ["other-mover"],
    attemptId: attempt,
  }], slugs, attempt);
  assert.equal(comparison.action, "conflict");
  const disposition = mergeDialogDisposition({
    dismissed: false,
    failed: false,
    result: { ok: false, reason: "import_attempt_conflict", inventoryId: created.rowId },
  });
  assert.equal(disposition.toast, "conflict");
  assert.equal(disposition.clearAttempt, false);
  assert.equal(disposition.clearDeviceResearch, false);
  assert.equal(durableImportAttemptId(storage, fingerprint, () => otherAttempt), attempt);
  const again = retry(store, {
    userId: "owner",
    attemptId: attempt,
    columnPresent: true,
    indexes: { name: true, attempt: true },
    newId: "saved-2",
  });
  assert.equal(again.status, "reused");
  assert.equal(again.rowId, "saved-1");
  const third = retry(store, {
    userId: "owner",
    attemptId: attempt,
    columnPresent: true,
    indexes: { name: true, attempt: true },
    newId: "saved-3",
  });
  assert.equal(third.status, "reused");
  assert.equal(store.length, 1);
  assert.equal(store[0].inventory, payload.inventory);
  const changed = planInventoryImport(store.map((row) => ({
    id: row.id,
    name: row.name,
    inventory: row.inventory,
    mode: row.mode,
    movePreset: row.movePreset,
    attemptId: row.attemptId,
  })), otherPayload, attempt);
  assert.equal(changed.action, "conflict");
  assert.equal(store.length, 1);
  assert.equal(store[0].inventory, payload.inventory);
  const contrast = store.map((row) => ({ ...row }));
  clearDurableImportAttempt(storage, fingerprint);
  const minted = durableImportAttemptId(storage, fingerprint, () => otherAttempt);
  assert.equal(minted, otherAttempt);
  const duplicated = retry(contrast, {
    userId: "owner",
    attemptId: minted,
    columnPresent: true,
    indexes: { name: true, attempt: true },
    newId: "saved-dup",
  });
  assert.equal(duplicated.status, "inserted");
  assert.equal(contrast.length, 2);
  assert.equal(store.length, 1);
});

test("the comparison conflict keeps a committed inventory id and the dialog does not clear that attempt", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const action = readFileSync(join(root, "actions", "save-my-move.ts"), "utf8");
  const dialog = readFileSync(join(root, "components", "save-my-move", "local-merge-dialog.tsx"), "utf8");
  const comparison = action.slice(action.indexOf("if (input.compareSlugs"));
  assert.match(comparison, /importAttemptConflict\(results\.inventoryId\)/);
  assert.doesNotMatch(comparison, /\.delete\(/);
  assert.doesNotMatch(comparison, /\.update\(/);
  const conflict = dialog.slice(dialog.indexOf("disposition.toast === 'conflict'"), dialog.indexOf("disposition.toast !== 'saved'"));
  assert.match(conflict, /disposition\.clearAttempt/);
  assert.match(conflict, /recoverConflictedImportAttempt/);
  assert.match(conflict, /continue this attempt/);
  assert.doesNotMatch(conflict, /clearLocalMergeStorage/);
  assert.doesNotMatch(conflict, /clearDurableImportAttempt/);
});

test("candidate pages from the two lookups keep one copy of a row", () => {
  const row = { id: "same", name: inventoryAttemptName(attempt) };
  assert.deepEqual(combineImportCandidates([row], [row]).map((item) => item.id), ["same"]);
});

test("the merge action queries historical nulls and the dialog does not read thrown text", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const action = readFileSync(join(root, "actions", "save-my-move.ts"), "utf8");
  const dialog = readFileSync(join(root, "components", "save-my-move", "local-merge-dialog.tsx"), "utf8");
  const nullLookups = action.match(/\.is\('import_attempt_id', null\)/g) ?? [];
  assert.equal(nullLookups.length, 2);
  assert.match(action, /recoverRacedImport/);
  assert.doesNotMatch(action, /import_attempt_conflict:/);
  assert.doesNotMatch(dialog, /error\.message/);
  assert.doesNotMatch(dialog, /message\.includes\(/);
  const skip = dialog.slice(dialog.indexOf("const handleSkip"), dialog.indexOf("return ("));
  assert.match(skip, /dismissMergeForSession/);
  assert.doesNotMatch(skip, /clearLocalMergeStorage/);
  assert.doesNotMatch(skip, /clearDurableImportAttempt/);
});

function memoryStorage(): AttemptStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
}
