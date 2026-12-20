import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const moveRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const activity = readFileSync(join(moveRoot, "actions", "save-my-move.ts"), "utf8");
const plans = readFileSync(join(moveRoot, "actions", "move-plans.ts"), "utf8");
const account = readFileSync(join(moveRoot, "actions", "account.ts"), "utf8");

function sliceBetween(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `${start} slice missing`);
  return source.slice(from, to);
}

test("plan and report counts use the columns the plan writer uses", () => {
  const counts = sliceBetween(
    activity,
    "export async function getMoveAccountActivity",
    "export async function getSavedInventoryAction",
  );
  assert.match(plans, /archived_at: input\.archived/);
  assert.match(plans, /payload: input\.plan/);
  assert.match(counts, /\.is\('archived_at', null\)/);
  assert.match(counts, /\.eq\('payload->>step', 'report'\)/);
  assert.doesNotMatch(counts, /\.eq\('archived', false\)/);
  assert.doesNotMatch(counts, /plan->>step/);
});

test("account export includes saved move plans", () => {
  const exported = sliceBetween(account, "export async function exportAccountDataAction", "export async function deleteAccountAction");
  assert.match(exported, /saved_move_plans/);
  assert.match(exported, /savedMovePlans/);
});
