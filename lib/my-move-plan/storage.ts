import { normalizeQuoteChecks } from '@/lib/my-move-plan/connect';
import { isIdentityPending, normalizePlanOwner, ownerForNewPlan, staleAccountWrite } from '@/lib/my-move-plan/plan-owner';
import { activeAccountPartition, isOpaqueAccountId } from '@/lib/save-my-move/device-partition';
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

const TAB_COPY_ID_KEY = 'mth-my-move-plan-copy-id';
const CALCULATOR_PERSIST_KEY = 'move-calculator-inventory';
const CALCULATOR_CHANGED_BY_KEY = 'mth-calculator-changed-by';
const PLAN_LIBRARY_KEY = 'mth-my-move-plans-library-v1';
const ACTIVE_PLAN_ID_KEY = 'mth-my-move-plan-active-id';
/** Same-tab calculator pages re-read the stored list. Other tabs use the storage event. */
export const CALCULATOR_SYNC_EVENT = 'mth-calculator-sync';

export type CalculatorListSource = { planId: string; owner: string | null } | null;

function newCopyId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  return `copy-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

function dropRetiredPlanNotes(): void {
  try {
    sessionStorage.removeItem('mth-move-removed-plan-v1');
    sessionStorage.removeItem('mth-calculator-inventory-source');
    sessionStorage.removeItem('mth-calculator-inventory-touched');
    localStorage.removeItem('move-calculator-inventory-revoked');
  } catch {
    // ignore
  }
}

/** The id of the plan copy in this tab. A legacy copy gets one on first read. An id with no copy is dropped. */
export function readTabCopyId(): string | null {
  if (typeof sessionStorage === 'undefined') return null;
  dropRetiredPlanNotes();
  let hasPlan = false;
  try {
    hasPlan = sessionStorage.getItem(MY_MOVE_PLAN_STORAGE_KEY) != null;
  } catch {
    return null;
  }
  const existing = sessionStorage.getItem(TAB_COPY_ID_KEY);
  if (!hasPlan) {
    if (existing) sessionStorage.removeItem(TAB_COPY_ID_KEY);
    return null;
  }
  if (existing) return existing;
  const created = newCopyId();
  try {
    sessionStorage.setItem(TAB_COPY_ID_KEY, created);
  } catch {
    return null;
  }
  return created;
}

export function assignNewTabCopyId(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(TAB_COPY_ID_KEY, newCopyId());
  } catch {
    // ignore
  }
}

function clearTabCopyId(): void {
  try {
    sessionStorage.removeItem(TAB_COPY_ID_KEY);
  } catch {
    // ignore
  }
}

type CalculatorPersist = {
  state?: {
    inventory?: unknown;
    undoStack?: unknown;
    inventorySource?: { planId?: string; owner?: string | null } | null;
    inventoryPlanToken?: string | null;
    [key: string]: unknown;
  };
  version?: number;
};

function readCalculatorPersist(): CalculatorPersist {
  if (typeof localStorage === 'undefined') return { state: {}, version: 2 };
  try {
    const raw = localStorage.getItem(CALCULATOR_PERSIST_KEY);
    if (!raw) return { state: {}, version: 2 };
    const parsed = JSON.parse(raw) as CalculatorPersist;
    if (!parsed || typeof parsed !== 'object') return { state: {}, version: 2 };
    parsed.state = parsed.state && typeof parsed.state === 'object' ? parsed.state : {};
    parsed.version = 2;
    return parsed;
  } catch {
    return { state: {}, version: 2 };
  }
}

const calculatorSyncHandlers = new Set<() => void>();

/** The open calculator store applies a list write even when it is not the window that stored it. */
export function subscribeCalculatorSync(handler: () => void): () => void {
  calculatorSyncHandlers.add(handler);
  return () => {
    calculatorSyncHandlers.delete(handler);
  };
}

type CalculatorScreenReleaseHandler = (nextAccountId: string | null, previousAccountId: string | null) => void;

const calculatorScreenReleaseHandlers = new Set<CalculatorScreenReleaseHandler>();

/** The open calculator applies the sign-in result to the list on this tab's screen. */
export function subscribeCalculatorScreenRelease(handler: CalculatorScreenReleaseHandler): () => void {
  calculatorScreenReleaseHandlers.add(handler);
  return () => {
    calculatorScreenReleaseHandlers.delete(handler);
  };
}

function writeCalculatorPersist(blob: CalculatorPersist): void {
  if (typeof localStorage === 'undefined') return;
  blob.version = 2;
  try {
    localStorage.setItem(CALCULATOR_PERSIST_KEY, JSON.stringify(blob));
    for (const handler of calculatorSyncHandlers) handler();
    window.dispatchEvent(new Event(CALCULATOR_SYNC_EVENT));
  } catch {
    // ignore
  }
}

export function readCalculatorListSource(): CalculatorListSource {
  const source = readCalculatorPersist().state?.inventorySource;
  if (!source || typeof source.planId !== 'string' || source.planId.length === 0) return null;
  const owner = source.owner == null || source.owner === 'guest' || isOpaqueAccountId(source.owner) ? source.owner ?? null : null;
  return { planId: source.planId, owner };
}

/** The open calculator list came from this saved plan. */
export function noteCalculatorListSource(planId: string, owner: string | null): void {
  if (!planId) return;
  const blob = readCalculatorPersist();
  if (!blob.state) blob.state = {};
  blob.state.inventorySource = { planId, owner };
  writeCalculatorPersist(blob);
}

function currentViewerKey(): string {
  const viewer = activeAccountPartition();
  return isOpaqueAccountId(viewer) ? viewer : 'guest';
}

export function markCalculatorChangedByViewer(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(CALCULATOR_CHANGED_BY_KEY, currentViewerKey());
  } catch {
    // ignore
  }
}

export function clearCalculatorChangedMark(): void {
  try {
    sessionStorage.removeItem(CALCULATOR_CHANGED_BY_KEY);
  } catch {
    // ignore
  }
}

export function calculatorChangedBy(): string | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const value = sessionStorage.getItem(CALCULATOR_CHANGED_BY_KEY);
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

function savedPlanOwner(planId: string): string | null | undefined {
  if (typeof localStorage === 'undefined') return undefined;
  const keys = [PLAN_LIBRARY_KEY];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key && key.startsWith(`${PLAN_LIBRARY_KEY}::acct:`)) keys.push(key);
  }
  for (const key of keys) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || 'null') as unknown;
      if (!Array.isArray(parsed)) continue;
      const row = parsed.find((item) => item && typeof item === 'object' && (item as { id?: string }).id === planId) as
        | { owner?: string | null }
        | undefined;
      if (row) return typeof row.owner === 'string' ? row.owner : null;
    } catch {
      // ignore
    }
  }
  return undefined;
}

/** Give the open list the owner its plan just received. */
export function noteCalculatorPlanOwner(planId: string, owner: string | null): void {
  const source = readCalculatorListSource();
  if (!source || source.planId !== planId || source.owner === owner) return;
  if (source.owner && source.owner !== 'guest' && isOpaqueAccountId(source.owner)) return;
  const blob = readCalculatorPersist();
  if (!blob.state) blob.state = {};
  blob.state.inventorySource = { planId, owner };
  writeCalculatorPersist(blob);
}

function clearAccountCalculatorList(): void {
  const blob = readCalculatorPersist();
  if (!blob.state) blob.state = {};
  blob.state.inventory = [];
  blob.state.undoStack = [];
  blob.state.inventorySource = null;
  blob.state.inventoryPlanToken = null;
  clearCalculatorChangedMark();
  writeCalculatorPersist(blob);
}

/**
 * At the end of a sign-in check, an account-owned list stays only for that account.
 * A guest or unlabelled list is left in place. Its changed mark does not carry over.
 */
export function releaseCalculatorForViewer(nextAccountId: string | null, previousAccountId: string | null): void {
  dropRetiredPlanNotes();
  if (previousAccountId !== nextAccountId) clearCalculatorChangedMark();
  const source = readCalculatorListSource();
  if (source && (source.owner == null || source.owner === 'guest') && isOpaqueAccountId(nextAccountId)) {
    const owner = savedPlanOwner(source.planId);
    if (owner && isOpaqueAccountId(owner)) noteCalculatorPlanOwner(source.planId, owner);
  }
  const current = readCalculatorListSource();
  if (current?.owner && current.owner !== 'guest' && isOpaqueAccountId(current.owner) && current.owner !== nextAccountId) {
    clearAccountCalculatorList();
  }
  for (const handler of calculatorScreenReleaseHandlers) handler(nextAccountId, previousAccountId);
}

/** Automatic save may write the plan now in the tab, or a change made by the person on the page. */
export function calculatorAutomaticSaveAllowed(): boolean {
  if (isIdentityPending()) return false;
  const changedBy = calculatorChangedBy();
  if (changedBy && changedBy === currentViewerKey()) return true;
  const source = readCalculatorListSource();
  if (!source) return false;
  const viewer = activeAccountPartition();
  if (source.owner && source.owner !== 'guest' && isOpaqueAccountId(source.owner) && source.owner !== viewer) return false;
  let activeId: string | null = null;
  try {
    activeId = localStorage.getItem(ACTIVE_PLAN_ID_KEY);
  } catch {
    activeId = null;
  }
  if (!activeId || source.planId !== activeId) return false;
  return loadMyMovePlan() != null;
}

/** A button may not save an account-owned list while the sign-in check is still running. */
export function accountOwnedListBlockedWhilePending(): boolean {
  if (!isIdentityPending()) return false;
  const source = readCalculatorListSource();
  return Boolean(source?.owner && source.owner !== 'guest' && isOpaqueAccountId(source.owner));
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
 * Write this tab's copy.
 * A screen passes expectedCopyId. Null means that screen loaded no id.
 * A mismatch writes nothing and leaves the tab as it is.
 * A save that began under an account that is no longer signed in clears the tab.
 * Pass owner null to keep the copy unlabelled (opening an unknown plan).
 */
export function saveMyMovePlan(
  state: MyMovePlanState,
  opts?: { owner?: 'guest' | string | null; expectedCopyId?: string | null; placeNewCopy?: boolean },
): MyMovePlanState | null {
  if (typeof window === 'undefined') return null;
  const screenChecked = Boolean(opts && Object.prototype.hasOwnProperty.call(opts, 'expectedCopyId'));
  if (screenChecked && (opts?.expectedCopyId ?? null) !== readTabCopyId()) return null;
  if (staleAccountWrite(state.planOwner) || staleAccountWrite(opts?.owner)) {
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
  let hadPlan = false;
  try {
    hadPlan = sessionStorage.getItem(MY_MOVE_PLAN_STORAGE_KEY) != null;
  } catch {
    hadPlan = false;
  }
  try {
    const payload = { ...stored };
    if (!owner) delete payload.planOwner;
    sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(payload));
    if (opts?.placeNewCopy || !hadPlan) assignNewTabCopyId();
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
    if (!had) {
      clearTabCopyId();
      return false;
    }
    sessionStorage.removeItem(MY_MOVE_PLAN_STORAGE_KEY);
    clearTabCopyId();
    notifyMyMovePlan();
    return true;
  } catch {
    return false;
  }
}