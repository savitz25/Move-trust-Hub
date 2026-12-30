import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  clearDurableImportAttempt,
  deviceImportFingerprint,
  durableImportAttemptId,
  recoverConflictedImportAttempt,
  type AttemptStorage,
} from "./guest-import-plan.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ATTEMPT = "123e4567-e89b-42d3-a456-426614174000";
const NEXT = "223e4567-e89b-42d3-a456-426614174000";

function sharedStorage(): AttemptStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
}

test("two tabs and a lost response keep one attempt id for the same device research", () => {
  const storage = sharedStorage();
  const fingerprint = deviceImportFingerprint({ inventory: { items: [{ id: "sofa" }] }, compareSlugs: ["a", "b"] });
  let issued = 0;
  const create = () => (issued++ === 0 ? ATTEMPT : NEXT);
  const firstTab = durableImportAttemptId(storage, fingerprint, create);
  const secondTab = durableImportAttemptId(storage, fingerprint, create);
  const afterLostResponse = durableImportAttemptId(storage, fingerprint, create);
  assert.equal(firstTab, ATTEMPT);
  assert.equal(secondTab, ATTEMPT);
  assert.equal(afterLostResponse, ATTEMPT);
  clearDurableImportAttempt(storage, fingerprint);
  const intentional = durableImportAttemptId(storage, fingerprint, create);
  assert.equal(intentional, NEXT);
});

test("a conflict clears the attempt and leaves the device fingerprint recoverable", () => {
  const storage = sharedStorage();
  const fingerprint = deviceImportFingerprint({ inventory: { items: [1] }, compareSlugs: [] });
  durableImportAttemptId(storage, fingerprint, () => ATTEMPT);
  const recovery = recoverConflictedImportAttempt(storage, fingerprint);
  assert.match(recovery.message, /device research is still here/);
  assert.equal(durableImportAttemptId(storage, fingerprint, () => NEXT), NEXT);
});

test("the import dialog stores the attempt in localStorage and the action writes import_attempt_id", () => {
  const dialog = readFileSync(join(root, "components", "save-my-move", "local-merge-dialog.tsx"), "utf8");
  const action = readFileSync(join(root, "actions", "save-my-move.ts"), "utf8");
  assert.match(dialog, /durableImportAttemptId\(localStorage/);
  assert.match(dialog, /mergeDialogDisposition/);
  assert.match(dialog, /reason === "import_attempt_conflict"|toast === 'conflict'/);
  assert.doesNotMatch(dialog, /error\.message/);
  assert.doesNotMatch(dialog, /message\.includes\(/);
  assert.doesNotMatch(dialog, /sessionStorage\.getItem\(ATTEMPT_KEY\)/);
  assert.match(action, /import_attempt_id/);
  const merge = action.slice(action.indexOf("export async function mergeLocalDataAction"));
  assert.match(merge, /23505/);
  assert.match(merge, /import_attempt_id', null/);
  assert.doesNotMatch(merge, /import_attempt_conflict:/);
});
