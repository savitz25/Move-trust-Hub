import { isVerifiedGoogleEvidence } from '@/lib/verification/rating-provenance';
import type { GooglePlacesData } from '@/lib/verification/types';
import type { Company } from '@/types';

/**
 * Company keys that hold a stored Google Places or BBB value.
 * They never go to a browser: not in HTML, page data or an API response.
 */
export const STORED_THIRD_PARTY_KEYS = [
  'googleData',
  'googleSummary',
  'publicScrapeData',
  'placeAssociationContext',
  'ratingProvenance',
  'overallRating',
  'reviewCount',
  'ratingBreakdown',
  'bbbRating',
  'bbbAccredited',
  'bbbConfirmed',
  'bbbLastChecked',
  'bbbCustomerReviews',
  'bbbDataHash',
  'bbbBusinessId',
  'bbbAlertCount',
] as const;

export type StoredThirdPartyKey = (typeof STORED_THIRD_PARTY_KEYS)[number];

/** Leaves the keys out. `normalizeCompanyForDisplay` fills typed blanks on the client. */
export function omitStoredThirdPartyFields<T extends object>(company: T): T {
  const next = { ...company } as Record<string, unknown>;
  for (const key of STORED_THIRD_PARTY_KEYS) delete next[key];
  return next as T;
}

const NO_BREAKDOWN: Company['ratingBreakdown'] = {
  fiveStar: 0,
  fourStar: 0,
  threeStar: 0,
  twoStar: 0,
  oneStar: 0,
};

/** Only the place ID, for the profile's outbound Google Maps link. */
function placeIdOnly(placeId: string): GooglePlacesData {
  return {
    place_id: placeId,
    status: 'ok',
    source: 'google_places_api',
    name: null,
    rating: null,
    review_count: null,
    review_snippets: [],
    last_fetched: '',
  } as unknown as GooglePlacesData;
}

export function hasPlaceIdOnly(google: Company['googleData']): boolean {
  return Boolean(google?.place_id?.trim()) && google?.rating == null && google?.review_count == null;
}

/**
 * The mapped company without stored Google or BBB values. The place ID stays only when
 * the listing was confirmed as this company's, so a list row carries none.
 * `reviewCount` is null, not 0: the count is not shown, which is not "no reviews".
 */
export function withoutStoredThirdPartyValues(company: Company): Company {
  const provenance = company.ratingProvenance;
  const placeId = isVerifiedGoogleEvidence(provenance) ? company.googleData?.place_id?.trim() : '';
  const { placeAssociationContext: _holders, ...rest } = company;
  return {
    ...rest,
    googleData: placeId ? placeIdOnly(placeId) : null,
    publicScrapeData: null,
    ratingProvenance: provenance
      ? { ...provenance, rating: null, reviewCount: null, placeId: null, placeName: null, scopeLabel: '' }
      : provenance,
    overallRating: 0,
    reviewCount: null,
    ratingBreakdown: NO_BREAKDOWN,
    bbbRating: 'NR',
    bbbAccredited: false,
    bbbLastChecked: null,
    bbbCustomerReviews: 0,
    bbbDataHash: null,
    bbbBusinessId: null,
    bbbAlertCount: 0,
  };
}
