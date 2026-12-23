/**
 * The active guest plan. Session storage is the open tab copy.
 * The library in localStorage is what survives a new tab on this device.
 * Sign-in is not required.
 */

import {
  mergeInventoryIntoPlan,
  mergeQuoteCheckIntoPlan,
  normalizeQuoteChecks,
  planHasSavedWork,
  type QuoteCheckAttachInput,
} from '@/lib/my-move-plan/connect';
import {
  getActivePlanId,
  listLocalPlans,
  setActivePlanId,
  upsertActivePlanFromState,
} from '@/lib/my-move-plan/plan-library';
import { clearMyMovePlan, loadMyMovePlan, saveMyMovePlan } from '@/lib/my-move-plan/storage';
import {
  EMPTY_PLAN_STATE,
  type MyMovePlanState,
  type PlanInventoryItem,
} from '@/lib/my-move-plan/types';
import type { MovePresetId } from '@/lib/moving-calculator/move-presets';

let ensuringActivePlan = false;

function stamp(plan: MyMovePlanState): MyMovePlanState {
  return {
    ...EMPTY_PLAN_STATE,
    ...plan,
    shortlist: Array.isArray(plan.shortlist) ? plan.shortlist.filter(Boolean) : [],
    inventory: Array.isArray(plan.inventory) ? plan.inventory.filter(Boolean) : [],
    quoteChecks: normalizeQuoteChecks(plan.quoteChecks),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Open the active device plan in this tab.
 * When the library copy is newer, it replaces the tab copy.
 * A cleared active id does not pull an older plan back in.
 */
export function ensureActivePlanInSession(): MyMovePlanState | null {
  if (ensuringActivePlan) return loadMyMovePlan();
  ensuringActivePlan = true;
  try {
    const session = loadMyMovePlan();
    const activeId = getActivePlanId();
    const active = activeId ? listLocalPlans({ includeArchived: true }).find((row) => row.id === activeId) : null;
    const sessionWork = planHasSavedWork(session);
    const libraryWork = Boolean(active && planHasSavedWork(active.plan));

    if (sessionWork && libraryWork && active) {
      const sessionTime = Date.parse(session?.updatedAt ?? '') || 0;
      const libraryTime = Date.parse(active.updatedAt) || 0;
      if (libraryTime > sessionTime) {
        saveMyMovePlan(stamp(active.plan));
        return loadMyMovePlan();
      }
      return session;
    }
    if (sessionWork) return session;
    if (libraryWork && active) {
      saveMyMovePlan(stamp(active.plan));
      return loadMyMovePlan();
    }
    return session;
  } finally {
    ensuringActivePlan = false;
  }
}

/** Write the plan to this tab and to the device library. */
export function saveActiveGuestPlan(
  state: MyMovePlanState,
  opts?: { forceNew?: boolean }
): MyMovePlanState {
  const plan = stamp(state);
  saveMyMovePlan(plan);
  if (planHasSavedWork(plan)) {
    upsertActivePlanFromState(plan, { forceNew: opts?.forceNew });
  }
  return plan;
}

export function saveInventoryOntoActivePlan(
  items: PlanInventoryItem[],
  preset?: MovePresetId | null
): MyMovePlanState {
  const existing = ensureActivePlanInSession();
  return saveActiveGuestPlan(mergeInventoryIntoPlan(existing, items, preset));
}

export function attachQuoteCheckToActivePlan(input: QuoteCheckAttachInput): MyMovePlanState {
  const existing = ensureActivePlanInSession();
  return saveActiveGuestPlan(mergeQuoteCheckIntoPlan(existing, input));
}

/**
 * Leave the current library record in place and clear the open tab
 * so the next save creates a new plan instead of replacing this one.
 */
export function detachActivePlanForNewRoute(): void {
  clearMyMovePlan();
  setActivePlanId(null);
}
