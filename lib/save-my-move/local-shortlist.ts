/**
 * Device-local mover shortlist — works for guests and as cloud soft-fallback.
 * Guest rows stay on the historical key. Rows written while an opaque account
 * id is active go to that account's key and are omitted after sign-out.
 */

import { activeAccountPartition, storageKeyFor } from '@/lib/save-my-move/device-partition';

export type LocalSavedMover = {
  companySlug: string;
  companyName: string;
  notes?: string | null;
  savedAt: string;
  origin?: 'guest' | 'account';
};

const STORAGE_KEY = 'mth-local-saved-movers';

function readKey(key: string): LocalSavedMover[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (row): row is LocalSavedMover =>
        Boolean(row && typeof row === 'object' && typeof (row as LocalSavedMover).companySlug === 'string')
    );
  } catch {
    return [];
  }
}

function writeKey(key: string, rows: LocalSavedMover[]) {
  if (typeof localStorage === 'undefined') throw new Error('Device storage is unavailable');
  localStorage.setItem(key, JSON.stringify(rows.map(({ origin: _origin, ...row }) => row)));
}

function visibleKeys(): Array<{ key: string; origin: 'guest' | 'account' }> {
  const accountId = activeAccountPartition();
  const keys: Array<{ key: string; origin: 'guest' | 'account' }> = [{ key: STORAGE_KEY, origin: 'guest' }];
  if (accountId) keys.push({ key: storageKeyFor(STORAGE_KEY, accountId), origin: 'account' });
  return keys;
}

function readRaw(): LocalSavedMover[] {
  return visibleKeys().flatMap(({ key, origin }) => readKey(key).map((row) => ({ ...row, origin })));
}

export function listLocalSavedMovers(): LocalSavedMover[] {
  return readRaw().sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export function getLocalSavedMoverSlugs(): string[] {
  return readRaw().map((r) => r.companySlug);
}

export function isLocalMoverSaved(companySlug: string): boolean {
  return readRaw().some((r) => r.companySlug === companySlug);
}

export function addLocalSavedMover(input: {
  companySlug: string;
  companyName: string;
  notes?: string | null;
}): LocalSavedMover {
  const accountId = activeAccountPartition();
  const key = accountId ? storageKeyFor(STORAGE_KEY, accountId) : STORAGE_KEY;
  const rows = readKey(key).filter((r) => r.companySlug !== input.companySlug);
  const row: LocalSavedMover = {
    companySlug: input.companySlug,
    companyName: input.companyName.trim() || input.companySlug,
    notes: input.notes ?? null,
    savedAt: new Date().toISOString(),
    origin: accountId ? 'account' : 'guest',
  };
  writeKey(key, [row, ...rows]);
  return row;
}

export function updateLocalSavedMoverNotes(companySlug: string, notes: string): LocalSavedMover | null {
  for (const { key, origin } of visibleKeys()) {
    const rows = readKey(key);
    const index = rows.findIndex((row) => row.companySlug === companySlug);
    if (index < 0) continue;
    const next = { ...rows[index], notes, origin };
    rows[index] = next;
    writeKey(key, rows);
    return next;
  }
  return null;
}

export function removeLocalSavedMover(companySlug: string, origin?: 'guest' | 'account'): void {
  for (const entry of visibleKeys()) {
    if (origin && entry.origin !== origin) continue;
    const rows = readKey(entry.key);
    if (!rows.some((row) => row.companySlug === companySlug)) continue;
    writeKey(entry.key, rows.filter((row) => row.companySlug !== companySlug));
  }
}

export function clearLocalSavedMovers(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    for (const entry of visibleKeys()) localStorage.removeItem(entry.key);
  } catch {
    // ignore
  }
}
