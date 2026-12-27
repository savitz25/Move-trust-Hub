/**
 * Inventory vs estimate volume/weight comparison.
 * Deterministic thresholds. No fraud accusations.
 * A saved list is not compared until the person says it is for this move.
 */

import { estimateWeight, LBS_PER_CU_FT } from '@/lib/moving-calculator/estimates';
import { getActivePlanId, getLocalPlan } from '@/lib/my-move-plan/plan-library';
import { loadMyMovePlan } from '@/lib/my-move-plan/storage';
import type { MyMovePlanState } from '@/lib/my-move-plan/types';
import type {
  InventoryComparisonResult,
  InventoryComparisonStatus,
  QuoteCheckFinding,
} from '@/lib/move-quote-check/types';

/** Kept for callers that still mention the older moderate band. */
export const VOLUME_MODERATE_PCT = 0.12;
export const VOLUME_MODERATE_ABS_CUFT = 80;
/** Material: ≥25% or ≥200 cu.ft absolute */
export const VOLUME_MATERIAL_PCT = 0.25;
export const VOLUME_MATERIAL_ABS_CUFT = 200;

export const WEIGHT_MODERATE_PCT = 0.15;
export const WEIGHT_MODERATE_ABS_LBS = 600;
export const WEIGHT_MATERIAL_PCT = 0.28;
export const WEIGHT_MATERIAL_ABS_LBS = 1500;

export type UserInventoryTotals = {
  cubicFeet: number;
  weightLbs: number;
  itemCount: number;
  source: 'calculator_local' | 'move_plan';
  /** ISO time the list was saved. Absent on lists stored before this field. */
  savedAt?: string | null;
  planId?: string | null;
  /** Origin → destination when the list belongs to a move plan. */
  planRoute?: string | null;
};

export type InventoryConfirmation = 'pending' | 'yes' | 'no';

export type InventoryComparison = InventoryComparisonResult;

const CALCULATOR_KEY = 'move-calculator-inventory';
const INVENTORY_OLD_MS = 60 * 24 * 60 * 60 * 1000;

export function inventoryLooksIncompleteOrOld(
  inventory: UserInventoryTotals,
  now = Date.now()
): boolean {
  if (inventory.itemCount < 10) return true;
  if (inventory.cubicFeet < 200) return true;
  if (inventory.savedAt) {
    const saved = Date.parse(inventory.savedAt);
    if (Number.isFinite(saved) && now - saved > INVENTORY_OLD_MS) return true;
  }
  return false;
}

/** Incomplete or old lists default to "No". Otherwise wait for an answer. */
export function defaultInventoryConfirmation(
  inventory: UserInventoryTotals | null,
  now = Date.now()
): InventoryConfirmation {
  if (!inventory) return 'pending';
  return inventoryLooksIncompleteOrOld(inventory, now) ? 'no' : 'pending';
}

export function formatInventorySavedDate(iso: string | null | undefined): string {
  if (!iso) return 'date not recorded';
  const saved = Date.parse(iso);
  if (!Number.isFinite(saved)) return 'date not recorded';
  return new Date(saved).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Sentence shown above the comparison, before any volume finding. */
export function inventoryConfirmPrompt(inventory: UserInventoryTotals): string {
  const cu = Math.round(inventory.cubicFeet).toLocaleString('en-US');
  const items = inventory.itemCount.toLocaleString('en-US');
  const date = formatInventorySavedDate(inventory.savedAt);
  const plan = inventory.planRoute ? ` · plan: ${inventory.planRoute}` : '';
  return `We found an inventory on this device: ${cu} cu ft, ${items} items, saved ${date}${plan}. Is this the inventory for this move?`;
}

type RawInventoryItem = { volume?: number; quantity?: number };

function totalsFromItems(items: RawInventoryItem[]): { cubicFeet: number; itemCount: number } | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  const cubicFeet = items.reduce(
    (sum, item) => sum + (Number(item.volume) || 0) * (Number(item.quantity) || 0),
    0
  );
  if (cubicFeet <= 0) return null;
  const itemCount = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  return { cubicFeet: Math.round(cubicFeet * 10) / 10, itemCount };
}

function routeLabel(plan: MyMovePlanState | null | undefined): string | null {
  if (!plan) return null;
  const from = plan.fromPlace?.label?.trim();
  const to = plan.toPlace?.label?.trim();
  if (from && to) return `${from} → ${to}`;
  return from || to || null;
}

function totalsFromPlan(
  plan: MyMovePlanState,
  planId: string | null,
  savedAt: string | null
): UserInventoryTotals | null {
  const totals = totalsFromItems(plan.inventory ?? []);
  if (!totals) return null;
  return {
    cubicFeet: totals.cubicFeet,
    weightLbs: estimateWeight(totals.cubicFeet),
    itemCount: totals.itemCount,
    source: 'move_plan',
    savedAt,
    planId,
    planRoute: routeLabel(plan),
  };
}

/**
 * Prefer the inventory saved on the active My Move plan.
 * Otherwise use the calculator list on this device. Older lists have no plan label.
 */
export function loadUserInventoryTotals(): UserInventoryTotals | null {
  if (typeof window === 'undefined') return null;
  try {
    const activeId = getActivePlanId();
    if (activeId) {
      const record = getLocalPlan(activeId);
      const fromLibrary = record
        ? totalsFromPlan(record.plan, record.id, record.updatedAt || record.plan.updatedAt || null)
        : null;
      if (fromLibrary) return fromLibrary;
    }

    const session = loadMyMovePlan();
    if (session && session.inventory.length > 0) {
      const sessionTotals = totalsFromPlan(session, activeId, session.updatedAt || null);
      if (sessionTotals) return sessionTotals;
    }

    const raw = localStorage.getItem(CALCULATOR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      state?: {
        inventory?: RawInventoryItem[];
        inventorySavedAt?: string;
        inventorySource?: { planId?: string } | null;
      };
    };
    const totals = totalsFromItems(parsed.state?.inventory ?? []);
    if (!totals) return null;
    const sourcePlanId = parsed.state?.inventorySource?.planId || null;
    const linked = sourcePlanId ? getLocalPlan(sourcePlanId) : null;
    return {
      cubicFeet: totals.cubicFeet,
      weightLbs: estimateWeight(totals.cubicFeet),
      itemCount: totals.itemCount,
      source: sourcePlanId ? 'move_plan' : 'calculator_local',
      savedAt: parsed.state?.inventorySavedAt ?? null,
      planId: sourcePlanId,
      planRoute: routeLabel(linked?.plan),
    };
  } catch {
    return null;
  }
}

function parsePositiveNumber(raw: string): number | null {
  const n = Number(String(raw).replace(/[,$]/g, '').trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/**
 * Compare mover estimate volume/weight to a confirmed inventory.
 * Percentage is (estimate − inventory) ÷ inventory.
 * Nothing high or review is raised until the person says this list is for this move.
 */
export function compareInventoryToEstimate(input: {
  estimateCubicFeet: string;
  estimateWeightLbs: string;
  userInventory: UserInventoryTotals | null;
  useUserInventory: boolean;
  confirmation?: InventoryConfirmation;
}): InventoryComparison {
  const moverCuFt = parsePositiveNumber(input.estimateCubicFeet);
  const moverWeightEntered = parsePositiveNumber(input.estimateWeightLbs);
  const user = input.useUserInventory ? input.userInventory : null;
  const confirmation = input.confirmation ?? 'pending';

  if (!user) {
    return {
      status: 'unavailable',
      basis: 'none',
      moverCuFt,
      moverWeightLbs: moverWeightEntered,
      userCuFt: null,
      userWeightLbs: null,
      userItemCount: null,
      absDiffCuFt: null,
      pctDiffCuFt: null,
      absDiffLbs: null,
      pctDiffLbs: null,
      headline: 'No MoveTrustHub inventory on this device yet',
      body: 'Build an inventory in the Moving Calculator to compare your volume and weight against the mover’s estimate figures.',
      prompt: 'Open the Moving Calculator to create or update your inventory, then re-run Quote Check.',
    };
  }

  const caution = inventoryLooksIncompleteOrOld(user);
  const prompt = inventoryConfirmPrompt(user);

  if (confirmation !== 'yes') {
    const waiting = confirmation === 'pending';
    return {
      status: waiting ? 'awaiting_confirmation' : 'declined',
      basis: 'none',
      moverCuFt,
      moverWeightLbs: moverWeightEntered,
      userCuFt: user.cubicFeet,
      userWeightLbs: user.weightLbs,
      userItemCount: user.itemCount,
      absDiffCuFt: null,
      pctDiffCuFt: null,
      absDiffLbs: null,
      pctDiffLbs: null,
      headline: waiting
        ? 'Inventory comparison is waiting for your answer above.'
        : 'Inventory comparison skipped',
      body: waiting
        ? prompt
        : caution
          ? `${prompt} This inventory looks incomplete or old. Comparison stays off until you say this list is for this move.`
          : 'You said this saved inventory is not for this move, so it was not compared to the estimate.',
      prompt,
      looksIncompleteOrOld: caution,
    };
  }

  if (moverCuFt == null && moverWeightEntered == null) {
    return {
      status: 'unavailable',
      basis: 'none',
      moverCuFt: null,
      moverWeightLbs: null,
      userCuFt: user.cubicFeet,
      userWeightLbs: user.weightLbs,
      userItemCount: user.itemCount,
      absDiffCuFt: null,
      pctDiffCuFt: null,
      absDiffLbs: null,
      pctDiffLbs: null,
      headline: 'Estimate volume/weight not entered',
      body: `Your saved inventory is about ${Math.round(user.cubicFeet).toLocaleString('en-US')} cu. ft. (~${user.weightLbs.toLocaleString('en-US')} lbs at ${LBS_PER_CU_FT} lb/cu ft). Add the mover’s cubic feet or weight from the estimate to compare.`,
      prompt: 'Enter estimate cubic feet and/or weight on the questionnaire, then regenerate the report.',
      looksIncompleteOrOld: caution,
    };
  }

  if (moverCuFt != null) {
    const delta = moverCuFt - user.cubicFeet;
    const abs = Math.abs(delta);
    const pctRatio = user.cubicFeet > 0 ? delta / user.cubicFeet : 0;
    const pctAbs = Math.abs(pctRatio);
    const pctRounded = Math.round(pctAbs * 100);
    const material = abs >= VOLUME_MATERIAL_ABS_CUFT || pctAbs >= VOLUME_MATERIAL_PCT;
    const status: InventoryComparisonStatus = !material ? 'aligned' : delta < 0 ? 'below' : 'above';
    return {
      status,
      basis: 'volume',
      moverCuFt,
      moverWeightLbs: moverWeightEntered,
      userCuFt: user.cubicFeet,
      userWeightLbs: user.weightLbs,
      userItemCount: user.itemCount,
      absDiffCuFt: Math.round(abs * 10) / 10,
      pctDiffCuFt: Math.round(pctRatio * 1000) / 10,
      absDiffLbs: null,
      pctDiffLbs: null,
      headline:
        status === 'aligned'
          ? 'Volume figures are relatively close'
          : status === 'below'
            ? `Estimate is ${pctRounded}% below your inventory`
            : `Estimate is ${pctRounded}% above your inventory`,
      body:
        status === 'below'
          ? 'Low estimates often grow on moving day. Ask the mover to re-survey or confirm the inventory in writing before you sign.'
          : status === 'above'
            ? "Confirm what's included (packing, bulky items) and update your list if needed."
            : `Mover estimate: ~${Math.round(moverCuFt).toLocaleString('en-US')} cu. ft. · Your inventory: ~${Math.round(user.cubicFeet).toLocaleString('en-US')} cu. ft. (difference ~${Math.round(abs).toLocaleString('en-US')} cu. ft., ~${pctRounded}%). Still confirm major items are listed.`,
      prompt,
      looksIncompleteOrOld: caution,
    };
  }

  const moverW = moverWeightEntered!;
  const delta = moverW - user.weightLbs;
  const abs = Math.abs(delta);
  const pctRatio = user.weightLbs > 0 ? delta / user.weightLbs : 0;
  const pctAbs = Math.abs(pctRatio);
  const pctRounded = Math.round(pctAbs * 100);
  const material = abs >= WEIGHT_MATERIAL_ABS_LBS || pctAbs >= WEIGHT_MATERIAL_PCT;
  const status: InventoryComparisonStatus = !material ? 'aligned' : delta < 0 ? 'below' : 'above';
  return {
    status,
    basis: 'weight',
    moverCuFt: null,
    moverWeightLbs: moverW,
    userCuFt: user.cubicFeet,
    userWeightLbs: user.weightLbs,
    userItemCount: user.itemCount,
    absDiffCuFt: null,
    pctDiffCuFt: null,
    absDiffLbs: Math.round(abs),
    pctDiffLbs: Math.round(pctRatio * 1000) / 10,
    headline:
      status === 'aligned'
        ? 'Weight figures are relatively close'
        : status === 'below'
          ? `Estimate is ${pctRounded}% below your inventory`
          : `Estimate is ${pctRounded}% above your inventory`,
    body:
      status === 'below'
        ? 'Low estimates often grow on moving day. Ask the mover to re-survey or confirm the inventory in writing before you sign.'
        : status === 'above'
          ? "Confirm what's included (packing, bulky items) and update your list if needed."
          : `Mover estimate weight: ~${moverW.toLocaleString('en-US')} lbs · Your inventory (~${Math.round(user.cubicFeet)} cu. ft. × ${LBS_PER_CU_FT} lb/cu ft): ~${user.weightLbs.toLocaleString('en-US')} lbs. Still confirm major items.`,
    prompt,
    looksIncompleteOrOld: caution,
  };
}

export function inventoryComparisonFindings(comparison: InventoryComparison): QuoteCheckFinding[] {
  if (comparison.status === 'unavailable') {
    return [
      {
        id: 'inventory_unavailable_prompt',
        family: 'inventory_compare',
        severity: 'info',
        status: 'missing_unclear',
        title: comparison.headline,
        explanation: comparison.body,
        action:
          comparison.prompt ??
          'Add estimate volume/weight and/or build a MoveTrustHub inventory to enable comparison.',
        citation:
          'MoveTrustHub inventory uses the Moving Calculator model (cu. ft. and 7 lb/cu ft weight estimate) — educational planning only.',
      },
    ];
  }
  if (comparison.status === 'awaiting_confirmation') {
    return [
      {
        id: 'inventory_awaiting_confirmation',
        family: 'inventory_compare',
        severity: 'info',
        status: 'missing_unclear',
        title: 'Inventory comparison is waiting for your answer above.',
        explanation: comparison.body,
        action: 'Choose Yes, compare or No, don’t compare before treating any volume gap as a finding.',
        citation: 'Comparison stays informational until you confirm the list is for this move.',
      },
    ];
  }
  if (comparison.status === 'declined') {
    return [
      {
        id: 'inventory_declined',
        family: 'inventory_compare',
        severity: 'info',
        status: 'present',
        title: 'Inventory comparison skipped',
        explanation: comparison.looksIncompleteOrOld
          ? 'This inventory looks incomplete or old, so it was not compared to the estimate. Update the list or confirm it if it is for this move.'
          : comparison.body,
        action: 'Update the inventory if this list is not the shipment on the estimate.',
        citation: 'A saved list on this device is not assumed to be the inventory for this move.',
      },
    ];
  }
  if (comparison.status === 'aligned') {
    return [
      {
        id: 'inventory_aligned',
        family: 'inventory_compare',
        severity: 'info',
        status: 'present',
        title: comparison.headline,
        explanation: comparison.body,
        action: 'Still walk the inventory line-by-line for specialty items and packing scope.',
        citation:
          'Within 25% and 200 cu. ft. (or 28% and 1,500 lbs) of your confirmed inventory. Not a price score.',
      },
    ];
  }
  if (comparison.status === 'above' || comparison.status === 'moderate_mismatch') {
    return [
      {
        id: comparison.status === 'above' ? 'inventory_above' : 'inventory_moderate_mismatch',
        family: 'inventory_compare',
        severity: 'review',
        status: 'needs_review',
        title: comparison.headline,
        explanation: comparison.body,
        action: 'Confirm what the estimate includes and update your list if items are missing.',
        citation:
          'Percentage is (estimate − inventory) ÷ inventory. Review when the estimate is at least 25% or 200 cu. ft. above your list.',
      },
    ];
  }
  return [
    {
      id: comparison.status === 'below' ? 'inventory_below' : 'inventory_material_mismatch',
      family: 'inventory_compare',
      severity: 'high',
      status: 'needs_review',
      title: comparison.headline,
      explanation: comparison.body,
      action: 'Ask the mover to re-survey or confirm the inventory in writing before you sign.',
      citation:
        'Percentage is (estimate − inventory) ÷ inventory. High priority when the estimate is at least 25% or 200 cu. ft. below your confirmed list.',
    },
  ];
}
