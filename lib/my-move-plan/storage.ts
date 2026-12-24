import { normalizeQuoteChecks, planHasSavedWork } from '@/lib/my-move-plan/connect';
import { normalizePlanOwner, ownerForNewPlan, staleAccountWrite } from '@/lib/my-move-plan/plan-owner';
import {
  EMPTY_PLAN_STATE,
  MY_MOVE_PLAN_STORAGE_KEY,
  type MyMovePlanState,
} from '@/lib/my-move-plan/types';

export const MY_MOVE_PLAN_EVENT = 'mth-my-move-plan';
/** Screens drop an account's data when the tab's account ends. This is not a plan save. */
export const MOVE_VIEWER_EVENT = 'mth-move-viewer-changed';

export function notifyMyMovePlan(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(MY_MOVE_PLAN_EVENT));
}

export function notifyMoveViewerChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(MOVE_VIEWER_EVENT));
}

const REMOVED_PLAN_KEY = 'mth-move-removed-plan-v1';
export const CALCULATOR_REVOKED_KEY = 'move-calculator-inventory-revoked';
export const CALCULATOR_SOURCE_KEY = 'mth-calculator-inventory-source';
export const CALCULATOR_TOUCHED_KEY = 'mth-calculator-inventory-touched';

type RemovedPlanNote = {
  fromLabel: string | null;
  inventoryKeys: string[];
  findings: string[];
};

function textKeys(values: unknown[]): string[] {
  return values.filter((value): value is string => typeof value === 'string' && value.length > 0);
}

function inventoryKeysOf(plan: MyMovePlanState | null | undefined): string[] {
  const items = Array.isArray(plan?.inventory) ? plan.inventory : [];
  return textKeys(items.map((item) => String(item?.id || item?.name || '')));
}

function findingKeysOf(plan: MyMovePlanState | null | undefined): string[] {
  const checks = Array.isArray(plan?.quoteChecks) ? plan.quoteChecks : [];
  return textKeys(checks.flatMap((check) => (Array.isArray(check?.findingTitles) ? check.findingTitles : [])));
}

function readRemovedNotes(): RemovedPlanNote[] {
  if (typeof sessionStorage === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(REMOVED_PLAN_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((note): note is RemovedPlanNote => Boolean(note) && typeof note === 'object');
  } catch {
    return [];
  }
}

function readRevokedCalculatorTokens(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CALCULATOR_REVOKED_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/** Stable note for the list loaded from one plan. A pre-release list has none. */
export function calculatorPlanToken(plan: MyMovePlanState | null | undefined): string {
  const items = (Array.isArray(plan?.inventory) ? plan.inventory : [])
    .map((item) => `${item?.id ?? ''}:${item?.name ?? ''}:${item?.quantity ?? ''}`)
    .join(',');
  return `plan:${plan?.fromPlace?.label ?? ''}:${items}`;
}

export function calculatorInventoryRevoked(token: string | null | undefined): boolean {
  if (!token) return false;
  return readRevokedCalculatorTokens().includes(token);
}

function revokeCalculatorPlanToken(plan: MyMovePlanState | null | undefined): void {
  if (!plan?.inventory?.length || typeof localStorage === 'undefined') return;
  const token = calculatorPlanToken(plan);
  const revoked = readRevokedCalculatorTokens();
  if (!revoked.includes(token)) {
    try {
      localStorage.setItem(CALCULATOR_REVOKED_KEY, JSON.stringify([...revoked, token]));
    } catch {
      // ignore
    }
  }
  try {
    const raw = sessionStorage.getItem(CALCULATOR_SOURCE_KEY);
    const parsed = raw ? (JSON.parse(raw) as { token?: string }) : null;
    if (parsed?.token === token) sessionStorage.removeItem(CALCULATOR_SOURCE_KEY);
    sessionStorage.removeItem(CALCULATOR_TOUCHED_KEY);
  } catch {
    // ignore
  }
}

/** Remember a plan whose tab copy was just removed, so a later save is not new work. */
export function rememberRemovedPlan(plan: MyMovePlanState | null | undefined): void {
  if (typeof sessionStorage === 'undefined' || !plan || !planHasSavedWork(plan)) return;
  const note: RemovedPlanNote = {
    fromLabel: plan.fromPlace?.label ?? null,
    inventoryKeys: inventoryKeysOf(plan),
    findings: findingKeysOf(plan),
  };
  if (!note.fromLabel && note.inventoryKeys.length === 0 && note.findings.length === 0) return;
  const notes = readRemovedNotes().filter((item) => JSON.stringify(item) !== JSON.stringify(note));
  notes.push(note);
  try {
    sessionStorage.setItem(REMOVED_PLAN_KEY, JSON.stringify(notes.slice(-8)));
  } catch {
    // ignore
  }
  revokeCalculatorPlanToken(plan);
}

/** True when this save still carries a plan whose tab copy was removed. */
export function saveCarriesRemovedPlan(state: MyMovePlanState | null | undefined): boolean {
  if (!state) return false;
  const keys = new Set(inventoryKeysOf(state));
  const findings = new Set(findingKeysOf(state));
  const from = state.fromPlace?.label ?? null;
  return readRemovedNotes().some((note) => {
    if (note.inventoryKeys.some((key) => keys.has(key))) return true;
    if (!note.fromLabel || from !== note.fromLabel) return false;
    if (note.findings.length === 0) return note.inventoryKeys.length === 0;
    return note.findings.some((key) => findings.has(key));
  });
}

export function noteCalculatorSeedToken(plan: MyMovePlanState): string {
  const token = calculatorPlanToken(plan);
  (globalThis as { __mthCalcSeedToken?: string }).__mthCalcSeedToken = token;
  try {
    sessionStorage.setItem(CALCULATOR_SOURCE_KEY, JSON.stringify({ token }));
    sessionStorage.removeItem(CALCULATOR_TOUCHED_KEY);
  } catch {
    // ignore
  }
  return token;
}

export function takeCalculatorSeedToken(): string | null {
  const holder = globalThis as { __mthCalcSeedToken?: string };
  const token = typeof holder.__mthCalcSeedToken === 'string' ? holder.__mthCalcSeedToken : null;
  delete holder.__mthCalcSeedToken;
  return token;
}

export function markCalculatorInventoryTouched(): void {
  try {
    sessionStorage.setItem(CALCULATOR_TOUCHED_KEY, '1');
  } catch {
    // ignore
  }
}

/** Automatic calculator save: the plan now in the tab, or a change made this visit. */
export function calculatorSeedAllowsAutomaticSave(): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  let token: string | null = null;
  try {
    const raw = sessionStorage.getItem(CALCULATOR_SOURCE_KEY);
    const parsed = raw ? (JSON.parse(raw) as { token?: string }) : null;
    token = typeof parsed?.token === 'string' ? parsed.token : null;
  } catch {
    token = null;
  }
  if (calculatorInventoryRevoked(token)) return false;
  let touched = false;
  try {
    touched = sessionStorage.getItem(CALCULATOR_TOUCHED_KEY) === '1';
  } catch {
    touched = false;
  }
  if (touched) return true;
  if (!token) return false;
  const plan = loadMyMovePlan();
  return Boolean(plan) && calculatorPlanToken(plan) === token;
}

export function loadMyMovePlan(): MyMovePlanState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(MY_MOVE_PLAN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MyMovePlanState;
    if (!parsed || typeof parsed !== 'object') return null;
    const planOwner = normalizePlanOwner(parsed.planOwner);
    return {
      ...EMPTY_PLAN_STATE,
      ...parsed,
      shortlist: Array.isArray(parsed.shortlist)
        ? parsed.shortlist.filter((m) => m && typeof m === 'object')
        : [],
      inventory: Array.isArray(parsed.inventory)
        ? parsed.inventory.filter((i) => i && typeof i === 'object')
        : [],
      quoteChecks: normalizeQuoteChecks(parsed.quoteChecks),
      ...(planOwner ? { planOwner } : { planOwner: undefined }),
    };
  } catch {
    return null;
  }
}

/**
 * Write this tab's copy. Returns null when the write began under an account
 * that is no longer signed in. A refused write clears the tab. It does not
 * send a plan event when the tab was already empty.
 * Pass owner null to keep the copy unlabelled (opening an unknown plan).
 */
export function saveMyMovePlan(
  state: MyMovePlanState,
  opts?: { owner?: 'guest' | string | null },
): MyMovePlanState | null {
  if (typeof window === 'undefined') return null;
  if (staleAccountWrite(state.planOwner) || staleAccountWrite(opts?.owner)) {
    rememberRemovedPlan(loadMyMovePlan() ?? state);
    clearMyMovePlan();
    notifyMoveViewerChanged();
    return null;
  }
  const owner = opts && 'owner' in opts
    ? opts.owner ?? undefined
    : (normalizePlanOwner(state.planOwner) ?? ownerForNewPlan());
  const stored: MyMovePlanState = {
    ...state,
    quoteChecks: normalizeQuoteChecks(state.quoteChecks),
    updatedAt: new Date().toISOString(),
    ...(owner ? { planOwner: owner } : { planOwner: undefined }),
  };
  try {
    const payload = { ...stored };
    if (!owner) delete payload.planOwner;
    sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(payload));
    notifyMyMovePlan();
    return stored;
  } catch {
    return null;
  }
}

/** Remove this tab's copy. Sends a plan event only when a copy was actually there. */
export function clearMyMovePlan(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const had = sessionStorage.getItem(MY_MOVE_PLAN_STORAGE_KEY) !== null;
    if (!had) return false;
    sessionStorage.removeItem(MY_MOVE_PLAN_STORAGE_KEY);
    notifyMyMovePlan();
    return true;
  } catch {
    return false;
  }
}