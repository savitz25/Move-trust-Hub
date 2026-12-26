export const LEGACY_INVENTORY_IMPORT_NAME = "Imported from this device";
export const LEGACY_COMPARISON_IMPORT_NAME = "Imported comparison";

/** PostgREST returns at most this many lookup rows unless a higher limit is set. */
export const IMPORT_LOOKUP_LIMIT = 1000;

const ATTEMPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type InventoryImportRow = {
  id: string;
  name: string;
  inventory: unknown;
  mode: string | null;
  movePreset: string | null;
  attemptId?: string | null;
};

export type ComparisonImportRow = {
  id: string;
  name: string;
  companySlugs: string[];
  attemptId?: string | null;
};

export type InventoryImportPayload = {
  inventory: unknown;
  mode: string | null;
  movePreset: string | null;
};

export type ImportPlan =
  | { action: "reuse"; rowId: string }
  | { action: "insert"; name: string }
  | { action: "conflict" }
  | { action: "incomplete" }
  | { action: "rejected" };

export function isImportAttemptId(value: string): boolean {
  return ATTEMPT_ID.test(value);
}

const IMPORT_ATTEMPT_COLUMN = "import_attempt_id";
const COLUMN_WORDS = new Set([
  "column", "of", "relation", "does", "not", "exist", "could", "find", "the",
  "in", "schema", "cache", "saved_inventories", "saved_comparisons", "public",
]);

/** True only for a missing import_attempt_id column. Any other column stays a hard failure. */
export function missingImportAttemptColumn(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: string; message?: string; details?: string };
  if (record.code !== "42703" && record.code !== "PGRST204") return false;
  const text = `${record.message ?? ""} ${record.details ?? ""}`;
  if (!text.includes(IMPORT_ATTEMPT_COLUMN)) return false;
  const columns = (text.match(/[a-z_][a-z0-9_]*/gi) ?? [])
    .map((token) => token.toLowerCase())
    .filter((token) => !COLUMN_WORDS.has(token));
  return columns.length === 1 && columns[0] === IMPORT_ATTEMPT_COLUMN;
}

export const IMPORT_ATTEMPT_STORAGE_KEY = "mth-guest-import-attempts-v1";

export type AttemptStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export function deviceImportFingerprint(input: { inventory?: unknown; compareSlugs?: readonly string[] | null }): string {
  return stable({ inventory: input.inventory ?? null, compareSlugs: normalizedSlugs([...(input.compareSlugs ?? [])]) });
}

/**
 * One browser profile shares this id across tabs. A lost response keeps the id.
 * Success removes it. A conflict before any inventory commit removes it.
 * A conflict after inventory has committed keeps it so the retry reuses that row.
 */
export function durableImportAttemptId(storage: AttemptStorage, fingerprint: string, createId: () => string): string | null {
  const map = readAttemptMap(storage);
  const existing = map[fingerprint];
  if (existing && isImportAttemptId(existing)) return existing;
  const created = createId();
  if (!isImportAttemptId(created)) return null;
  map[fingerprint] = created;
  storage.setItem(IMPORT_ATTEMPT_STORAGE_KEY, JSON.stringify(map));
  return created;
}

export function clearDurableImportAttempt(storage: AttemptStorage, fingerprint: string) {
  const map = readAttemptMap(storage);
  delete map[fingerprint];
  storage.setItem(IMPORT_ATTEMPT_STORAGE_KEY, JSON.stringify(map));
}

export function recoverConflictedImportAttempt(storage: AttemptStorage, fingerprint: string) {
  clearDurableImportAttempt(storage, fingerprint);
  return {
    cleared: true as const,
    message: "This import did not finish. Your device research is still here. Save again to start a new attempt.",
  };
}

function readAttemptMap(storage: AttemptStorage): Record<string, string> {
  try {
    const raw = storage.getItem(IMPORT_ATTEMPT_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) as Record<string, string> : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function inventoryAttemptName(attemptId: string): string {
  return `${LEGACY_INVENTORY_IMPORT_NAME} (attempt:${attemptId})`;
}

export function comparisonAttemptName(attemptId: string): string {
  return `${LEGACY_COMPARISON_IMPORT_NAME} (attempt:${attemptId})`;
}

/**
 * The attempt id is the idempotency key. Matching inventory contents is not
 * enough to reuse a row, and a different body under the same attempt is not
 * overwritten.
 */
export function planInventoryImport(
  rows: InventoryImportRow[],
  payload: InventoryImportPayload,
  attemptId: string,
  limit = IMPORT_LOOKUP_LIMIT,
): ImportPlan {
  return planImport(rows, attemptId, limit, inventoryAttemptName(attemptId), (row) => sameInventory(row, payload));
}

export function planComparisonImport(
  rows: ComparisonImportRow[],
  slugs: string[],
  attemptId: string,
  limit = IMPORT_LOOKUP_LIMIT,
): ImportPlan {
  const wanted = stable(normalizedSlugs(slugs));
  return planImport(rows, attemptId, limit, comparisonAttemptName(attemptId), (row) => stable(normalizedSlugs(row.companySlugs)) === wanted);
}

export type SyntheticImportRow = {
  id: string;
  userId: string;
  attemptId: string;
  body: string;
};

const ATTEMPT_NAME_PREFIXES = [
  "Imported from this device (attempt:",
  "Imported comparison (attempt:",
] as const;

/** Only generated attempt names are unique. A customer name is not. */
export function isAttemptImportName(name: string): boolean {
  return ATTEMPT_NAME_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/**
 * Write-time uniqueness for one import attempt name.
 * Two callers that both decided "insert" from an older snapshot still produce one row.
 * A different name, including an intentional second copy, is inserted.
 */
export function commitUniqueAttemptName<T extends { userId: string; name: string }>(
  rows: T[],
  input: T,
): { rows: T[]; outcome: "inserted" | "reused" } {
  if (!isAttemptImportName(input.name)) return { rows: [...rows, input], outcome: "inserted" };
  const existing = rows.find((row) => row.userId === input.userId && row.name === input.name);
  if (existing) return { rows, outcome: "reused" };
  return { rows: [...rows, input], outcome: "inserted" };
}

/** Serialized commit. A second call with the latest rows cannot insert the same attempt twice. */
export function commitSyntheticImport(
  rows: SyntheticImportRow[],
  input: SyntheticImportRow,
): { rows: SyntheticImportRow[]; outcome: "inserted" | "reused" | "conflict" | "rejected" } {
  if (!isImportAttemptId(input.attemptId)) return { rows, outcome: "rejected" };
  const existing = rows.filter((row) => row.userId === input.userId && row.attemptId === input.attemptId);
  if (existing.some((row) => row.body !== input.body)) return { rows, outcome: "conflict" };
  if (existing.length > 0) return { rows, outcome: "reused" };
  return { rows: [...rows, input], outcome: "inserted" };
}

/**
 * A row belongs to this owner and this attempt.
 * A historical row has a null attempt id and the generated attempt name.
 * Another non-null attempt id is a different import, even when the display name matches.
 */
export function ownsImportCandidate(
  row: { userId: string; name: string; attemptId?: string | null },
  scope: { userId: string; attemptId: string; attemptName: string; columnPresent: boolean },
): boolean {
  if (row.userId !== scope.userId) return false;
  if (!scope.columnPresent) return row.name === scope.attemptName;
  const storedAttempt = row.attemptId ?? null;
  return storedAttempt === scope.attemptId || (storedAttempt === null && row.name === scope.attemptName);
}

/** Attempt-id matches first, then historical null-id rows, without duplicating an id. */
export function combineImportCandidates<T extends { id: string }>(byAttemptId: readonly T[], historicalNullName: readonly T[]): T[] {
  const seen = new Set<string>();
  const combined: T[] = [];
  for (const row of [...byAttemptId, ...historicalNullName]) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    combined.push(row);
  }
  return combined;
}

/**
 * After SQLSTATE 23505, reuse only a row the planner accepts.
 * An unexplained violation is not an insert and not an overwrite.
 */
export function recoverRacedImport(decision: ImportPlan):
  | { outcome: "reuse"; rowId: string }
  | { outcome: "conflict" }
  | { outcome: "unexplained" } {
  if (decision.action === "reuse") return { outcome: "reuse", rowId: decision.rowId };
  if (decision.action === "insert") return { outcome: "unexplained" };
  return { outcome: "conflict" };
}

export type MergeDialogDisposition = {
  clearAttempt: boolean;
  clearDeviceResearch: boolean;
  toast: "saved" | "conflict" | "unavailable" | "none";
};

/** Expected import results only. Thrown server-action text is not an input. */
export function mergeDialogDisposition(input: {
  dismissed: boolean;
  failed: boolean;
  result?: { ok: true } | { ok: false; reason: "import_attempt_conflict"; inventoryId?: string } | null;
}): MergeDialogDisposition {
  if (input.dismissed) return { clearAttempt: false, clearDeviceResearch: false, toast: "none" };
  if (!input.failed && input.result && !input.result.ok && input.result.reason === "import_attempt_conflict") {
    const inventoryCommitted = typeof input.result.inventoryId === "string" && input.result.inventoryId.length > 0;
    return { clearAttempt: !inventoryCommitted, clearDeviceResearch: false, toast: "conflict" };
  }
  if (input.failed || !input.result || !input.result.ok) {
    return { clearAttempt: false, clearDeviceResearch: false, toast: "unavailable" };
  }
  return { clearAttempt: true, clearDeviceResearch: true, toast: "saved" };
}

function planImport<T extends { id: string; name: string; attemptId?: string | null }>(
  rows: T[],
  attemptId: string,
  limit: number,
  attemptName: string,
  sameBody: (row: T) => boolean,
): ImportPlan {
  if (!isImportAttemptId(attemptId)) return { action: "rejected" };
  const matches = rows.filter((row) => {
    const storedAttempt = row.attemptId ?? null;
    return storedAttempt === attemptId || (storedAttempt === null && row.name === attemptName);
  });
  if (matches.some((row) => !sameBody(row))) return { action: "conflict" };
  if (matches.length > 1) return { action: "conflict" };
  if (rows.length >= limit) return { action: "incomplete" };
  if (matches.length === 1) return { action: "reuse", rowId: matches[0].id };
  return { action: "insert", name: attemptName };
}

function sameInventory(row: InventoryImportRow, payload: InventoryImportPayload): boolean {
  return stable(row.inventory) === stable(payload.inventory)
    && (row.mode ?? null) === (payload.mode ?? null)
    && (row.movePreset ?? null) === (payload.movePreset ?? null);
}

function normalizedSlugs(slugs: string[]): string[] {
  return [...new Set(slugs.map((slug) => slug.trim()).filter(Boolean))].sort();
}

function stable(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, sortValue(item)]),
    );
  }
  return value;
}
