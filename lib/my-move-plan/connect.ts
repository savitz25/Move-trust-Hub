/**
 * Pure joins between the Moving Calculator, Move Plan shortlist, and Quote Check.
 * Guest plans stay on the device. These functions do not read or write storage.
 */

import type { MovePresetId } from '@/lib/moving-calculator/move-presets';
import type { ConfirmedPlace } from '@/components/location/location-place-input';
import {
  EMPTY_PLAN_STATE,
  type MyMovePlanState,
  type MyMovePlanStep,
  type PlanInventoryItem,
  type PlanQuoteCheckSummary,
} from '@/lib/my-move-plan/types';

const MAX_CHECKS = 8;
const MAX_TITLES = 12;

export type QuoteCheckAttachInput = {
  id: string;
  savedAt: string;
  estimateTypeLabel: string;
  summaryHeadline: string;
  findingTitles: string[];
  usdot?: string;
  companyName?: string;
  toolPath?: string;
};

export type WorkspaceProgress = {
  route: string;
  routeSet: boolean;
  inventoryDone: boolean;
  inventoryCount: number;
  inventoryVolume: number;
  shortlistCount: number;
  shortlistNames: string[];
  estimatesChecked: number;
  findingTitles: string[];
};

export type MoveNextAction = {
  id: 'add-inventory' | 'set-route' | 'shortlist' | 'quote-check' | 'review-findings';
  label: string;
  /** Null means the action stays on this page (open the plan step). */
  href: string | null;
  description: string;
};

function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Keep only the compact finding fields. Drop pasted estimate text and payment notes. */
export function normalizeQuoteChecks(value: unknown): PlanQuoteCheckSummary[] {
  if (!Array.isArray(value)) return [];
  const out: PlanQuoteCheckSummary[] = [];
  for (const row of value) {
    if (!row || typeof row !== 'object') continue;
    const record = row as Record<string, unknown>;
    const id = clip(record.id, 80);
    const savedAt = clip(record.savedAt, 40);
    if (!id || !savedAt) continue;
    const titles = Array.isArray(record.findingTitles)
      ? record.findingTitles
          .filter((title): title is string => typeof title === 'string' && title.trim().length > 0)
          .slice(0, MAX_TITLES)
          .map((title) => title.trim().slice(0, 160))
      : [];
    const usdot = clip(record.usdot, 16).replace(/\D/g, '').slice(0, 12);
    const companyName = clip(record.companyName, 120);
    const toolPath = clip(record.toolPath, 80);
    out.push({
      id,
      savedAt,
      estimateTypeLabel: clip(record.estimateTypeLabel, 80),
      summaryHeadline: clip(record.summaryHeadline, 180),
      findingTitles: titles,
      ...(usdot ? { usdot } : {}),
      ...(companyName ? { companyName } : {}),
      toolPath: toolPath.startsWith('/') ? toolPath : '/tools/move-quote-check',
    });
  }
  return out.slice(0, MAX_CHECKS);
}

function inventoryStats(items: PlanInventoryItem[] | null | undefined): {
  count: number;
  volume: number;
} {
  const list = Array.isArray(items) ? items : [];
  let count = 0;
  let volume = 0;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const quantity = Number(item.quantity);
    const cubic = Number(item.volume);
    if (!Number.isFinite(quantity) || quantity <= 0) continue;
    count += quantity;
    if (Number.isFinite(cubic) && cubic > 0) volume += cubic * quantity;
  }
  return { count, volume: Math.round(volume) };
}

export function planHasSavedWork(plan: MyMovePlanState | null | undefined): boolean {
  if (!plan || typeof plan !== 'object') return false;
  const shortlist = Array.isArray(plan.shortlist) ? plan.shortlist.filter(Boolean) : [];
  const stats = inventoryStats(plan.inventory);
  return (
    Boolean(plan.fromPlace?.label?.trim()) ||
    Boolean(plan.toPlace?.label?.trim()) ||
    shortlist.length > 0 ||
    stats.count > 0 ||
    normalizeQuoteChecks(plan.quoteChecks).length > 0
  );
}

export function routeLabel(plan: MyMovePlanState | null | undefined): string {
  const from = plan?.fromPlace?.label?.trim() || '';
  const to = plan?.toPlace?.label?.trim() || '';
  if (from && to) return `${from} → ${to}`;
  if (from) return from;
  if (to) return to;
  return 'Not set';
}

export function workspaceProgress(plan: MyMovePlanState | null | undefined): WorkspaceProgress {
  const stats = inventoryStats(plan?.inventory);
  const movers = (Array.isArray(plan?.shortlist) ? plan.shortlist : []).filter(Boolean);
  const names = movers
    .map((mover) => (mover && typeof mover.name === 'string' ? mover.name.trim() : ''))
    .filter((name) => name.length > 0);
  const checks = normalizeQuoteChecks(plan?.quoteChecks);
  const findingTitles = checks.flatMap((check) => check.findingTitles).slice(0, MAX_TITLES);
  return {
    route: routeLabel(plan),
    routeSet: routeLabel(plan) !== 'Not set',
    inventoryDone: stats.count > 0,
    inventoryCount: stats.count,
    inventoryVolume: stats.volume,
    shortlistCount: movers.length,
    shortlistNames: names,
    estimatesChecked: checks.length,
    findingTitles,
  };
}

/** The single next step that unblocks the rest of the move research. */
export function nextMoveAction(plan: MyMovePlanState | null | undefined): MoveNextAction {
  const progress = workspaceProgress(plan);
  if (!progress.inventoryDone) {
    return {
      id: 'add-inventory',
      label: 'Save an inventory in the Moving Calculator',
      href: planHasSavedWork(plan) ? '/moving-calculator?fromPlan=1' : '/moving-calculator',
      description: 'Add what you are moving. Saving it here keeps the list with this plan.',
    };
  }
  if (!progress.routeSet) {
    return {
      id: 'set-route',
      label: 'Set your route',
      href: null,
      description: 'Confirm where you are moving from so you can shortlist movers for this load.',
    };
  }
  if (progress.shortlistCount < 1) {
    return {
      id: 'shortlist',
      label: 'Shortlist movers',
      href: null,
      description: 'Pick movers to research for this route. The shortlist stays on this device.',
    };
  }
  if (progress.estimatesChecked < 1) {
    return {
      id: 'quote-check',
      label: 'Check an estimate',
      href: '/tools/move-quote-check',
      description: 'Review a written estimate. Flags you save show up on this plan.',
    };
  }
  return {
    id: 'review-findings',
    label: 'Review quote flags',
    href: '#my-move-findings',
    description: 'Read the flags saved from Quote Check before you pay a deposit.',
  };
}

function loose(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function placeMatches(place: ConfirmedPlace | null | undefined, incoming: string): boolean {
  const inc = loose(incoming);
  if (!inc) return true;
  if (!place) return false;
  const candidates = [place.label, place.city, place.stateCode, place.stateSlug, place.zip ?? '']
    .map((part) => loose(String(part ?? '')))
    .filter((part) => part.length > 0);
  return candidates.some((part) => part === inc || part.startsWith(inc) || inc.startsWith(part));
}

/**
 * A new search must not replace a plan that already has a route, inventory,
 * shortlist, or quote-check findings. The same route text is not a conflict.
 */
export function incomingRouteConflicts(
  plan: MyMovePlanState | null | undefined,
  fromText: string,
  toText: string
): boolean {
  const from = fromText.trim();
  const to = toText.trim();
  if (!from && !to) return false;
  if (!planHasSavedWork(plan)) return false;
  if (!plan?.fromPlace && !plan?.toPlace) return true;
  return !placeMatches(plan?.fromPlace, from) || !placeMatches(plan?.toPlace, to);
}

function stepAfterInventory(base: MyMovePlanState): MyMovePlanStep {
  if (!base.fromPlace) return 'route';
  const shortlist = Array.isArray(base.shortlist) ? base.shortlist.filter(Boolean) : [];
  if (shortlist.length === 0) return 'shortlist';
  return base.step === 'route' ? 'shortlist' : base.step;
}

/** Write calculator items onto the active plan. Route, shortlist, and findings stay. */
export function mergeInventoryIntoPlan(
  existing: MyMovePlanState | null | undefined,
  items: PlanInventoryItem[],
  preset?: MovePresetId | null
): MyMovePlanState {
  const base: MyMovePlanState = {
    ...EMPTY_PLAN_STATE,
    ...(existing ?? {}),
    shortlist: Array.isArray(existing?.shortlist) ? existing.shortlist.filter(Boolean) : [],
    inventory: Array.isArray(existing?.inventory) ? existing.inventory : [],
    quoteChecks: normalizeQuoteChecks(existing?.quoteChecks),
  };
  const nextInventory = items.filter((item) => item && Number(item.quantity) > 0);
  return {
    ...base,
    preset: preset ?? base.preset,
    inventory: nextInventory.length > 0 ? nextInventory : base.inventory,
    step: stepAfterInventory(base),
    updatedAt: new Date().toISOString(),
  };
}

/** Append Quote Check findings. Does not copy raw estimate text onto the plan. */
export function mergeQuoteCheckIntoPlan(
  existing: MyMovePlanState | null | undefined,
  input: QuoteCheckAttachInput
): MyMovePlanState {
  const base: MyMovePlanState = {
    ...EMPTY_PLAN_STATE,
    ...(existing ?? {}),
    shortlist: Array.isArray(existing?.shortlist) ? existing.shortlist.filter(Boolean) : [],
    inventory: Array.isArray(existing?.inventory) ? existing.inventory : [],
  };
  const attached = normalizeQuoteChecks([
    {
      id: input.id,
      savedAt: input.savedAt,
      estimateTypeLabel: input.estimateTypeLabel,
      summaryHeadline: input.summaryHeadline,
      findingTitles: input.findingTitles,
      usdot: input.usdot,
      companyName: input.companyName,
      toolPath: input.toolPath ?? '/tools/move-quote-check',
    },
  ]);
  const quoteChecks = normalizeQuoteChecks([
    ...attached,
    ...normalizeQuoteChecks(existing?.quoteChecks).filter((row) => row.id !== input.id),
  ]);
  return {
    ...base,
    quoteChecks,
    updatedAt: new Date().toISOString(),
  };
}
