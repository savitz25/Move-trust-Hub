import type { HomeRouteMover } from '@/lib/home/resolve-route-from-zip';

/**
 * Optional factual filters for the Move Plan shortlist. They only hide movers;
 * they never reorder, score, or rank. A mover with no fact on file for an active
 * filter is hidden by that filter, because the fact cannot be confirmed.
 */
export type YearsOnFileThreshold = 'any' | '2' | '5' | '10';
export type ComplaintFilter = 'any' | 'none';

export type ShortlistFilters = {
  /** Only movers whose record says they serve the destination state. */
  servesDestination: boolean;
  minYearsOnFile: YearsOnFileThreshold;
  complaints: ComplaintFilter;
};

export const DEFAULT_SHORTLIST_FILTERS: ShortlistFilters = {
  servesDestination: false,
  minYearsOnFile: 'any',
  complaints: 'any',
};

export const YEARS_ON_FILE_OPTIONS: ReadonlyArray<{ value: YearsOnFileThreshold; label: string }> = [
  { value: 'any', label: 'Any' },
  { value: '2', label: '2+ years' },
  { value: '5', label: '5+ years' },
  { value: '10', label: '10+ years' },
];

export const COMPLAINT_OPTIONS: ReadonlyArray<{ value: ComplaintFilter; label: string }> = [
  { value: 'any', label: 'Any' },
  { value: 'none', label: '0 reported' },
];

type FilterFacts = Pick<
  HomeRouteMover,
  'servesDestinationState' | 'yearsOnFile' | 'fmcsaComplaints'
>;

export function countActiveShortlistFilters(filters: ShortlistFilters): number {
  return (
    (filters.servesDestination ? 1 : 0) +
    (filters.minYearsOnFile !== 'any' ? 1 : 0) +
    (filters.complaints !== 'any' ? 1 : 0)
  );
}

export function passesShortlistFilters(mover: FilterFacts, filters: ShortlistFilters): boolean {
  if (filters.servesDestination && mover.servesDestinationState !== true) return false;

  if (filters.minYearsOnFile !== 'any') {
    const min = Number(filters.minYearsOnFile);
    const years = mover.yearsOnFile;
    if (typeof years !== 'number' || !Number.isFinite(years) || years < min) return false;
  }

  if (filters.complaints === 'none') {
    const complaints = mover.fmcsaComplaints;
    if (typeof complaints !== 'number' || !Number.isFinite(complaints) || complaints !== 0) {
      return false;
    }
  }

  return true;
}

/** Keeps the incoming order. Filters only remove movers. */
export function applyShortlistFilters<T extends FilterFacts>(
  movers: readonly T[],
  filters: ShortlistFilters
): T[] {
  if (countActiveShortlistFilters(filters) === 0) return [...movers];
  return movers.filter((mover) => passesShortlistFilters(mover, filters));
}

/**
 * Star ratings show only when the company has at least one review and a rating.
 * A zero-review company shows plain text instead of an empty 0.0 star block.
 */
export function hasDisplayableStarRating(mover: {
  overallRating?: number | null;
  reviewCount?: number | null;
}): boolean {
  const rating = Number(mover.overallRating);
  const count = Number(mover.reviewCount);
  return Number.isFinite(rating) && rating > 0 && Number.isFinite(count) && count > 0;
}

/** Plain-text distance for a shortlist card. Null when unknown. */
export function formatPickupMiles(miles: number | null | undefined): string | null {
  if (typeof miles !== 'number' || !Number.isFinite(miles) || miles < 0) return null;
  if (miles === 0) return 'Same city as pickup';
  if (miles < 1) return 'Under 1 mi from pickup';
  return `About ${Math.round(miles)} mi from pickup`;
}
