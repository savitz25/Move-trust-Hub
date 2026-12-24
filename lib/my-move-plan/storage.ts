import { normalizeQuoteChecks } from '@/lib/my-move-plan/connect';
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