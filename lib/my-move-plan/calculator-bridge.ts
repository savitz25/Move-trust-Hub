/**
 * Bridge My Move Plan wizard inventory ↔ full Moving Calculator store.
 */

import type { InventoryItem } from '@/store/calculator-store';
import type { MovePresetId } from '@/lib/moving-calculator/move-presets';
import { saveActiveGuestPlan, saveInventoryOntoActivePlan } from '@/lib/my-move-plan/active-plan';
import { getActivePlanId, listLocalPlans } from '@/lib/my-move-plan/plan-library';
import {
  accountOwnedListBlockedWhilePending,
  calculatorAutomaticSaveAllowed,
  clearMyMovePlan,
  loadMyMovePlan,
  noteCalculatorListSource,
  readCalculatorListSource,
} from '@/lib/my-move-plan/storage';
import { isOpaqueAccountId } from '@/lib/save-my-move/device-partition';
import type { PlanInventoryItem } from '@/lib/my-move-plan/types';

/** Query flag: calculator was opened from the My Move Plan wizard. */
export const FROM_PLAN_QUERY = 'fromPlan';

export const CALCULATOR_FROM_PLAN_HREF = `/moving-calculator?${FROM_PLAN_QUERY}=1`;

export function isCalculatorFromPlan(searchParams: {
  get: (key: string) => string | null;
}): boolean {
  const v = searchParams.get(FROM_PLAN_QUERY);
  return v === '1' || v === 'true' || v === 'yes';
}

export function planItemsToCalculator(
  items: PlanInventoryItem[]
): Omit<InventoryItem, 'id'>[] {
  return items.map(({ name, volume, quantity, room }) => ({
    name,
    volume,
    quantity,
    room,
  }));
}

export function calculatorItemsToPlan(items: InventoryItem[]): PlanInventoryItem[] {
  return items
    .filter((i) => i && i.quantity > 0)
    .map((i) => ({
      id: i.id,
      name: i.name,
      volume: Number(i.volume) || 0,
      quantity: Number(i.quantity) || 0,
      room: i.room,
    }));
}

/** Push wizard inventory into the calculator before navigating. */
export function seedCalculatorFromPlan(opts: {
  loadFromShare: (
    items: Omit<InventoryItem, 'id'>[],
    mode?: 'room' | 'quick',
    preset?: MovePresetId | null
  ) => void;
}): boolean {
  const plan = loadMyMovePlan();
  if (!plan?.inventory?.length) return false;
  const owner = typeof plan.planOwner === 'string' ? plan.planOwner : null;
  if (isOpaqueAccountId(owner)) {
    const sourceMatches = readCalculatorListSource()?.owner === owner;
    const activeId = getActivePlanId();
    const savedRow = activeId
      ? listLocalPlans({ includeArchived: true }).find((row) => row.id === activeId)
      : undefined;
    if (!sourceMatches && savedRow?.owner !== owner) {
      clearMyMovePlan();
      return false;
    }
  }
  opts.loadFromShare(
    planItemsToCalculator(plan.inventory),
    'room',
    plan.preset ?? null
  );
  const planId = getActivePlanId();
  if (planId) noteCalculatorListSource(planId, owner);
  return true;
}

/**
 * The calculator's own timer. A leftover list is not written.
 * A list the person changed this visit still is.
 */
export function commitAutomaticCalculatorInventory(opts: {
  inventory: InventoryItem[];
  movePreset?: MovePresetId | null;
  step?: 'inventory' | 'report';
}): boolean {
  if (!opts.inventory?.length) return false;
  if (!calculatorAutomaticSaveAllowed()) return false;
  return pushCalculatorInventoryIntoPlan(opts);
}

export function pushCalculatorInventoryIntoPlan(opts: {
  inventory: InventoryItem[];
  movePreset?: MovePresetId | null;
  step?: 'inventory' | 'report';
}): boolean {
  if (!opts.inventory?.length) return false;
  if (accountOwnedListBlockedWhilePending()) return false;
  const saved = saveInventoryOntoActivePlan(
    calculatorItemsToPlan(opts.inventory),
    opts.movePreset
  );
  if (opts.step && saved.fromPlace && saved.step !== opts.step) {
    saveActiveGuestPlan({ ...saved, step: opts.step });
  }
  const written = new Set((loadMyMovePlan()?.inventory ?? []).map((item) => item.name));
  return opts.inventory.every((item) => written.has(item.name));
}

/** Finished calculator work opens the My Move workspace. */
export function returnToMyMoveReportPath(): string {
  return '/my-move';
}
