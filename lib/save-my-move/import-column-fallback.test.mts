import assert from "node:assert/strict";
import test from "node:test";

import { missingImportAttemptColumn } from "./guest-import-plan.ts";

test("the import fallback matches only a missing import_attempt_id column", () => {
  assert.equal(missingImportAttemptColumn({ code: "PGRST204", message: "Could not find the 'import_attempt_id' column of 'saved_inventories' in the schema cache" }), true);
  assert.equal(missingImportAttemptColumn({ code: "42703", message: 'column "import_attempt_id" of relation "saved_comparisons" does not exist' }), true);
  assert.equal(missingImportAttemptColumn({ code: "42703", message: 'column "notes" of relation "saved_inventories" does not exist' }), false);
  assert.equal(missingImportAttemptColumn({ code: "PGRST204", message: "Could not find the 'user_id' column of 'saved_inventories' in the schema cache" }), false);
  assert.equal(missingImportAttemptColumn({ code: "23505", message: "duplicate key" }), false);
  assert.equal(missingImportAttemptColumn(null), false);
});
