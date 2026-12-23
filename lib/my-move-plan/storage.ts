import { normalizeQuoteChecks } from '@/lib/my-move-plan/connect';
import {
  EMPTY_PLAN_STATE,
  MY_MOVE_PLAN_STORAGE_KEY,
  type MyMovePlanState,
} from '@/lib/my-move-plan/types';

export const MY_MOVE_PLAN_EVENT = 'mth-my-move-plan';

export function notifyMyMovePlan(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(MY_MOVE_PLAN_EVENT));
}

export function loadMyMovePlan(): MyMovePlanState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(MY_MOVE_PLAN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MyMovePlanState;
    if (!parsed || typeof parsed !== 'object') return null;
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
    };
  } catch {
    return null;
  }
}

export function saveMyMovePlan(state: MyMovePlanState): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(
      MY_MOVE_PLAN_STORAGE_KEY,
      JSON.stringify({
        ...state,
        quoteChecks: normalizeQuoteChecks(state.quoteChecks),
        updatedAt: new Date().toISOString(),
      })
    );
    notifyMyMovePlan();
  } catch {
    // quota / private mode
  }
}

export function clearMyMovePlan(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(MY_MOVE_PLAN_STORAGE_KEY);
    notifyMyMovePlan();
  } catch {
    // ignore
  }
}