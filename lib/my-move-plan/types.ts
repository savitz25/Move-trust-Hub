import type { MovePresetId } from '@/lib/moving-calculator/move-presets';
import type { HomeRouteMover } from '@/lib/home/resolve-route-from-zip';
import type { ConfirmedPlace } from '@/components/location/location-place-input';

export type MyMovePlanStep = 'route' | 'shortlist' | 'inventory' | 'report';

export type PlanInventoryItem = {
  id: string;
  name: string;
  volume: number;
  quantity: number;
  room?: string;
};

/** Compact Quote Check result. Never includes pasted estimate text. */
export type PlanQuoteCheckSummary = {
  id: string;
  savedAt: string;
  estimateTypeLabel: string;
  summaryHeadline: string;
  findingTitles: string[];
  usdot?: string;
  companyName?: string;
  toolPath: string;
};

export type MyMovePlanState = {
  step: MyMovePlanStep;
  fromPlace: ConfirmedPlace | null;
  toPlace: ConfirmedPlace | null;
  drivingMiles: number | null;
  shortlist: HomeRouteMover[];
  preset: MovePresetId | null;
  inventory: PlanInventoryItem[];
  /** Quote Check findings saved onto this plan. Absent on plans saved before this field. */
  quoteChecks?: PlanQuoteCheckSummary[];
  updatedAt: string;
  /** Stable device id copied onto an account payload so sync does not insert twice. */
  devicePlanId?: string;
  /**
   * Owner of this tab copy: "guest" or an account id.
   * Absent means the owner is unknown. Stripped before an account upload.
   */
  planOwner?: 'guest' | string;
};

export const MY_MOVE_PLAN_STORAGE_KEY = 'mth-my-move-plan-v1';

export const EMPTY_PLAN_STATE: MyMovePlanState = {
  step: 'route',
  fromPlace: null,
  toPlace: null,
  drivingMiles: null,
  shortlist: [],
  preset: null,
  inventory: [],
  quoteChecks: [],
  updatedAt: new Date(0).toISOString(),
};