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
import { holdQuoteCheckUntilIdentity, isIdentityPending, normalizePlanOwner } from '@/lib/my-move-plan/plan-owner';
import { clearMyMovePlan, loadMyMovePlan, saveMyMovePlan } from '@/lib/my-move-plan/storage';
import { activeAccountPartition } from '@/lib/save-my-move/device-partition';
import {
  EMPTY_PLAN_STATE,
  type MyMovePlanState,
  type PlanInventoryItem,
} from '@/lib/my-move-plan/types';
import type { MovePresetId } from '@/lib/moving-calculator/move-presets';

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
  const session = loadMyMovePlan();
  const activeId = getActivePlanId();
  const active = activeId ? listLocalPlans({ includeArchived: true }).find((row) => row.id === activeId) ?? null : null;
  const sessionOwner = normalizePlanOwner(session?.planOwner);
  const partition = activeAccountPartition();
  const sessionIsForeign = Boolean(sessionOwner && sessionOwner !== 'guest' && sessionOwner !== partition);

  if (sessionIsForeign) {
    if (activeId && !active) setActivePlanId(null);
    if (session) clearMyMovePlan();
    return null;
  }

  if (activeId && !active) {
    setActivePlanId(null);
    if (!sessionOwner) {
      if (session) clearMyMovePlan();
      return null;
    }
    return session;
  }

  const sessionWork = planHasSavedWork(session);
  const libraryWork = Boolean(active && planHasSavedWork(active.plan));

  if (sessionWork && libraryWork && active) {
    const sessionTime = Date.parse(session?.updatedAt ?? '') || 0;
    const libraryTime = Date.parse(active.updatedAt) || 0;
    if (libraryTime > sessionTime) {
      saveMyMovePlan(stamp(active.plan), { owner: active.owner ?? null, placeNewCopy: true });
      return loadMyMovePlan();
    }
    return session;
  }
  if (sessionWork) return session;
  if (libraryWork && active) {
    saveMyMovePlan(stamp(active.plan), { owner: active.owner ?? null, placeNewCopy: true });
    return loadMyMovePlan();
  }
  return session;
}

/**
 * What to show when the page returns from cache or gains focus.
 * A plan removed from the tab is cleared. Typing that was never that plan stays.
 */
export function planShownOnReturn(
  screen: MyMovePlanState | null,
  copyId?: string | null,
): 'clear' | 'keep' | MyMovePlanState {
  const saved = ensureActivePlanInSession();
  const tabHasPlan = Boolean(saved && ((saved.inventory?.length ?? 0) > 0 || saved.step));
  if (tabHasPlan && saved) return saved;
  if (copyId) return 'clear';
  return 'keep';
}

/** Write the plan to this tab and to the device library. */
export function saveActiveGuestPlan(
  state: MyMovePlanState,
  opts?: { forceNew?: boolean }
): MyMovePlanState {
  const plan = stamp(state);
  if (!planHasSavedWork(plan)) {
    const saved = saveMyMovePlan(plan);
    if (!saved) return loadMyMovePlan() ?? { ...EMPTY_PLAN_STATE };
    return loadMyMovePlan() ?? saved;
  }
  // The library sees the tab's current label. Writing the tab first would
  // drop that label while the sign-in check is still running.
  const record = upsertActivePlanFromState(plan, { forceNew: opts?.forceNew });
  if (!record) return loadMyMovePlan() ?? { ...EMPTY_PLAN_STATE };
  const saved = saveMyMovePlan(plan, { owner: record.owner ?? null });
  if (!saved) return loadMyMovePlan() ?? { ...EMPTY_PLAN_STATE };
  return loadMyMovePlan() ?? saved;
}

export function saveInventoryOntoActivePlan(
  items: PlanInventoryItem[],
  preset?: MovePresetId | null
): MyMovePlanState {
  const existing = ensureActivePlanInSession();
  return saveActiveGuestPlan(mergeInventoryIntoPlan(existing, items, preset));
}

export function attachQuoteCheckToActivePlan(input: QuoteCheckAttachInput): MyMovePlanState {
  // The sign-in check names the owner. Until then the quote check stays in this tab.
  if (isIdentityPending()) {
    holdQuoteCheckUntilIdentity(input);
    return loadMyMovePlan() ?? { ...EMPTY_PLAN_STATE };
  }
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
