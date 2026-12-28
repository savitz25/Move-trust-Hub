import type { HomeRouteMover } from '@/lib/home/resolve-route-from-zip';

/**
 * Optional factual filters for the Move Plan shortlist. They only hide movers;
 * they never reorder, score, or rank. A mover with no fact on file for an active
 * filter is hidden by that filter, because the fact cannot be confirmed.
 */
export type YearsOnFileThreshold = 'any' | '2' | '3' | '5' | '10';
export type ComplaintFilter = 'any' | 'none';

export type ShortlistFilters = {
  /** Only movers whose record says they serve the destination state. */
  servesDestination: boolean;
  minYearsOnFile: YearsOnFileThreshold;
  complaints: ComplaintFilter;
  /** Carrier or carrier/broker. Broker-only records drop out. Off by default. */
  carriersOnly?: boolean;
  /** Federal household-goods authority on file (cargo list or reviewed SAFER). Off by default. */
  householdGoodsAuthority?: boolean;
  /** A review count and a rating above zero. Off by default. */
  hasReviews?: boolean;
};

export const DEFAULT_SHORTLIST_FILTERS: ShortlistFilters = {
  servesDestination: false,
  minYearsOnFile: 'any',
  complaints: 'any',
  carriersOnly: false,
  householdGoodsAuthority: false,
  hasReviews: false,
};

export const YEARS_ON_FILE_OPTIONS: ReadonlyArray<{ value: YearsOnFileThreshold; label: string }> = [
  { value: 'any', label: 'Any' },
  { value: '3', label: '3+ years' },
  { value: '10', label: '10+ years' },
];

export const COMPLAINT_OPTIONS: ReadonlyArray<{ value: ComplaintFilter; label: string }> = [
  { value: 'any', label: 'Any' },
  { value: 'none', label: 'No complaints' },
];

type FilterFacts = Pick<
  HomeRouteMover,
  | 'servesDestinationState'
  | 'yearsOnFile'
  | 'fmcsaComplaints'
  | 'entityType'
  | 'services'
  | 'householdGoodsEvidence'
  | 'householdGoodsAuthorityOnFile'
  | 'overallRating'
  | 'reviewCount'
>;

export function countActiveShortlistFilters(filters: ShortlistFilters): number {
  return (
    (filters.servesDestination ? 1 : 0) +
    (filters.minYearsOnFile !== 'any' ? 1 : 0) +
    (filters.complaints !== 'any' ? 1 : 0) +
    (filters.carriersOnly ? 1 : 0) +
    (filters.householdGoodsAuthority ? 1 : 0) +
    (filters.hasReviews ? 1 : 0)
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

  if (filters.carriersOnly) {
    const entity = String(mover.entityType || '');
    const services = (mover.services ?? []).map((service) => String(service));
    const brokerOnly =
      /^broker$/i.test(entity) ||
      (services.some((service) => /^broker$/i.test(service)) &&
        !services.some((service) => /carrier/i.test(service)) &&
        !/carrier/i.test(entity));
    if (brokerOnly) return false;
  }

  if (filters.householdGoodsAuthority) {
    const evidence = mover.householdGoodsEvidence;
    const fromEvidence = evidence === 'fmcsa_cargo' || evidence === 'reviewed_safer';
    if (mover.householdGoodsAuthorityOnFile !== true && !fromEvidence) return false;
  }

  if (filters.hasReviews) {
    const rating = Number(mover.overallRating);
    const count = Number(mover.reviewCount);
    if (!(rating > 0 && count > 0)) return false;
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

type NamedRatingSource = {
  applicable?: boolean;
  source?: string;
  sourceLabel?: string;
  observedAt?: string | null;
  withheldReason?: string | null;
};

/**
 * A star rating shows only with a named source and an observation date.
 * Catalog numbers such as 4.3 / 6,510 have no review platform, so they stay hidden.
 */
export function hasDisplayableStarRating(mover: {
  overallRating?: number | null;
  reviewCount?: number | null;
  ratingProvenance?: NamedRatingSource | null;
}): boolean {
  const rating = Number(mover.overallRating);
  const count = Number(mover.reviewCount);
  if (!(Number.isFinite(rating) && rating > 0 && Number.isFinite(count) && count > 0)) return false;
  const source = mover.ratingProvenance;
  if (!source?.applicable || source.withheldReason) return false;
  if (!source.source || source.source === 'none' || source.source === 'stored_column') return false;
  if (!source.sourceLabel?.trim() || !source.observedAt) return false;
  return true;
}

/**
 * A stored zero is not an observation unless a non-Google source recorded it.
 * Withheld, missing, and Google-derived values stay "Rating not available".
 */
export function shortlistRatingLabel(mover: {
  overallRating?: number | null;
  reviewCount?: number | null;
  ratingProvenance?: NamedRatingSource | null;
}): 'No reviews yet' | 'Rating not available' {
  const source = mover.ratingProvenance;
  if (!source || source.withheldReason || source.applicable === false) return 'Rating not available';
  if (!source.source || source.source === 'none' || source.source === 'google_places_api' || source.source === 'stored_column') {
    return 'Rating not available';
  }
  const rating = Number(mover.overallRating);
  const count = Number(mover.reviewCount);
  const noRating = mover.overallRating == null || !Number.isFinite(rating) || rating === 0;
  const noReviews = mover.reviewCount != null && Number.isFinite(count) && count === 0;
  if (noRating && noReviews) return 'No reviews yet';
  return 'Rating not available';
}

/** "4.3 on Google Places, Nov 2, 2026". Null when the rating is not displayable. */
export function formatSourcedRating(mover: {
  overallRating?: number | null;
  reviewCount?: number | null;
  ratingProvenance?: NamedRatingSource | null;
}): string | null {
  if (!hasDisplayableStarRating(mover) || !mover.ratingProvenance?.observedAt) return null;
  const parsed = new Date(mover.ratingProvenance.observedAt);
  const date = Number.isNaN(parsed.getTime())
    ? mover.ratingProvenance.observedAt.slice(0, 10)
    : parsed.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
  return `${Number(mover.overallRating).toFixed(1)} on ${mover.ratingProvenance.sourceLabel}, ${date}`;
}

/** Plain-text distance for a shortlist card. Null when unknown. */
export function formatPickupMiles(miles: number | null | undefined): string | null {
  if (typeof miles !== 'number' || !Number.isFinite(miles) || miles < 0) return null;
  if (miles === 0) return 'Same city as pickup';
  if (miles < 1) return 'Under 1 mi from pickup';
  return `About ${Math.round(miles)} mi from pickup`;
}
