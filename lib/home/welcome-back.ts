import type { MyMovePlanState } from '@/lib/my-move-plan/types';

/**
 * Same arithmetic as lib/my-move-plan/inventory planInventoryTotals, kept here so
 * the homepage bundle does not load the furniture catalog.
 */
function planInventoryTotals(inventory: unknown): { totalVolume: number } {
  const items = Array.isArray(inventory) ? inventory : [];
  let totalVolume = 0;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const volume = Number((item as { volume?: unknown }).volume);
    const quantity = Number((item as { quantity?: unknown }).quantity);
    if (!Number.isFinite(volume) || !Number.isFinite(quantity)) continue;
    totalVolume += volume * quantity;
  }
  return { totalVolume: Math.round(totalVolume) };
}

/** The four My Move steps: route, shortlist, inventory, report. */
export const MY_MOVE_TOTAL_STEPS = 4;

export type WelcomeBackSummary = {
  origin: string | null;
  destination: string | null;
  completedSteps: number;
  totalSteps: number;
};

function placeName(place: MyMovePlanState['fromPlace']): string | null {
  const label = typeof place?.label === 'string' ? place.label : '';
  const city = typeof place?.city === 'string' ? place.city : '';
  const name = (city || label.split(',')[0] || '').trim();
  return name.length > 0 ? name : null;
}

/** True when a plan holds something the visitor saved: a route, movers, or inventory. */
export function planHasSavedData(plan: MyMovePlanState | null | undefined): boolean {
  if (!plan || typeof plan !== 'object') return false;
  const shortlist = Array.isArray(plan.shortlist) ? plan.shortlist.filter(Boolean) : [];
  const quoteChecks = Array.isArray(plan.quoteChecks) ? plan.quoteChecks.filter(Boolean) : [];
  return (
    Boolean(placeName(plan.fromPlace)) ||
    Boolean(placeName(plan.toPlace)) ||
    shortlist.length > 0 ||
    planInventoryTotals(plan.inventory).totalVolume > 0 ||
    quoteChecks.length > 0
  );
}

export function completedMoveSteps(plan: MyMovePlanState): number {
  const shortlist = Array.isArray(plan.shortlist) ? plan.shortlist.filter(Boolean) : [];
  const volume = planInventoryTotals(plan.inventory).totalVolume;
  let done = 0;
  if (placeName(plan.fromPlace)) done += 1;
  if (shortlist.length > 0) done += 1;
  if (volume > 0) done += 1;
  if (plan.step === 'report' && volume > 0) done += 1;
  return done;
}

/**
 * Pick the plan to welcome back: the plan open in this tab first, then the
 * active saved plan, then the most recently updated saved plan.
 */
export function pickWelcomeBackPlan(input: {
  sessionPlan: MyMovePlanState | null;
  activePlanId: string | null;
  savedPlans: Array<{ id: string; plan: MyMovePlanState; updatedAt: string }>;
}): MyMovePlanState | null {
  if (planHasSavedData(input.sessionPlan)) return input.sessionPlan;
  const saved = input.savedPlans.filter((record) => planHasSavedData(record.plan));
  const active = input.activePlanId ? saved.find((record) => record.id === input.activePlanId) : undefined;
  if (active) return active.plan;
  const newest = [...saved].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  )[0];
  return newest?.plan ?? null;
}

export function buildWelcomeBackSummary(plan: MyMovePlanState | null): WelcomeBackSummary | null {
  if (!plan || !planHasSavedData(plan)) return null;
  return {
    origin: placeName(plan.fromPlace),
    destination: placeName(plan.toPlace),
    completedSteps: completedMoveSteps(plan),
    totalSteps: MY_MOVE_TOTAL_STEPS,
  };
}

export function welcomeBackRouteText(summary: WelcomeBackSummary): string {
  if (summary.origin && summary.destination) {
    return `Your ${summary.origin} → ${summary.destination} move`;
  }
  if (summary.origin) return `Your move from ${summary.origin}`;
  if (summary.destination) return `Your move to ${summary.destination}`;
  return 'Your saved move';
}
