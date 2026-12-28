import { projectCompanyAssociation } from '@/lib/fmcsa/association-integrity';
import { applyRegulatoryEvidenceToCompany } from '@/lib/fmcsa/regulatory-evidence';
/**
 * Single source of truth for attaching Google + BBB enrichment to Company
 * for profile, compare, and directory display.
 *
 * Resolve order for Google:
 * 1. Existing usable googleData (verification_sources.google / google_data via mapRow)
 * 2. null — do not invent a Places snapshot from overall_rating
 *
 * Card and profile scalars go through rating-provenance so a stored column
 * cannot outrank a different location listing.
 *
 * BBB: never invent grades; only pass through publicScrapeData / bbbRating as mapped.
 */
import type { Company } from '@/types';
import type { GooglePlacesData } from '@/lib/verification/types';
import { isDisplayableGooglePlacesRating } from '@/lib/verification/google-places';
import { hasBbbPublicScrapeData } from '@/lib/verification/bbb-public-display';
import {
  SHOW_SCRAPED_BBB_CONTENT,
  SHOW_STORED_GOOGLE_PLACES_CONTENT,
  googleMapsReviewsUrl,
} from '@/lib/verification/third-party-content';

export type GoogleDisplayMeta = {
  available: boolean;
  rating: number | null;
  reviewCount: number | null;
  placeId: string | null;
  /** True when snapshot was rebuilt from rating columns (no place_id from Places API) */
  derivedFromColumns: boolean;
  mapsUrl: string | null;
};

/** Official Maps URL. No place ID → no link. */
export function googleMapsSearchUrl(
  company: Pick<Company, 'name' | 'googleData'>
): string | null {
  const g = company.googleData;
  return googleMapsReviewsUrl(g?.name?.trim() || company.name || 'moving company', g?.place_id);
}

/** Retired. Column numbers are not a Google Places observation. */
export function synthesizeGoogleFromRatingColumns(
  _company: Pick<Company, 'name' | 'overallRating' | 'reviewCount' | 'lastUpdated' | 'googleData'>
): GooglePlacesData | null {
  return null;
}

/**
 * Ensure company.googleData is displayable whenever we have stored ratings.
 * Always returns plain serializable fields (never throws).
 */
function stripStoredGooglePlacesFields(
  googleData: Company['googleData']
): Company['googleData'] {
  if (!googleData) return null;
  return {
    ...googleData,
    rating: null,
    review_count: null,
    formatted_address: null,
    phone: null,
    website_url: null,
    review_snippets: [],
    raw_response: undefined,
  };
}

function stripScrapedBbbFields(
  publicScrapeData: Company['publicScrapeData']
): Company['publicScrapeData'] {
  if (!publicScrapeData) return null;
  return {
    ...publicScrapeData,
    bbb_rating: null,
    bbb_accredited: null,
    bbb_review_count: null,
    bbb_details: null,
    bbb_accreditation_status: null,
    bbb_file_opened: null,
    bbb_accredited_since: null,
    bbb_profile_url: null,
    bbb_recent_reviews: [],
  };
}

function applyThirdPartyDisplayGates(
  company: Company,
  googleData: Company['googleData']
): Company {
  return {
    ...company,
    googleData: SHOW_STORED_GOOGLE_PLACES_CONTENT
      ? googleData
      : stripStoredGooglePlacesFields(googleData),
    publicScrapeData: SHOW_SCRAPED_BBB_CONTENT
      ? company.publicScrapeData ?? null
      : stripScrapedBbbFields(company.publicScrapeData ?? null),
  };
}

export function finalizeCompanyEnrichmentForDisplay(company: Company): Company {
  company = applyRegulatoryEvidenceToCompany(projectCompanyAssociation(company));
  try {
    let googleData = company.googleData ?? null;

    // Normalize status for legacy snapshots missing status but having rating
    if (
      googleData &&
      !googleData.status &&
      ((googleData.rating != null && googleData.rating > 0) ||
        (googleData.review_count != null && googleData.review_count > 0))
    ) {
      googleData = {
        ...googleData,
        status: 'ok',
        source: googleData.source ?? 'google_places_api',
      };
    }

    return applyThirdPartyDisplayGates(company, googleData);
  } catch {
    return applyThirdPartyDisplayGates(company, company.googleData ?? null);
  }
}

export function getGoogleDisplayMeta(company: Company): GoogleDisplayMeta & {
  status: string | null;
} {
  const finalized = finalizeCompanyEnrichmentForDisplay(company);
  const g = finalized.googleData;
  const available =
    SHOW_STORED_GOOGLE_PLACES_CONTENT && isDisplayableGooglePlacesRating(g);
  const derivedFromColumns = Boolean(
    available && g && !g.place_id && (company.overallRating > 0 || (company.reviewCount ?? 0) > 0)
  );
  return {
    available,
    status: g?.status ?? null,
    rating: available && g?.rating != null ? g.rating : null,
    reviewCount: available ? g?.review_count ?? null : null,
    placeId: g?.place_id ?? null,
    derivedFromColumns,
    mapsUrl: googleMapsSearchUrl(finalized),
  };
}

export function getBbbDisplaySafe(company: Company): {
  confirmed: boolean;
  rating: string | null;
  accredited: boolean;
} {
  // Strict: only confirmed bbb.org profile matches (never bare column letter grades).
  const confirmed =
    SHOW_SCRAPED_BBB_CONTENT && hasBbbPublicScrapeData(company.publicScrapeData);
  return {
    confirmed,
    rating: confirmed ? company.publicScrapeData?.bbb_rating ?? null : null,
    accredited: confirmed
      ? Boolean(company.bbbAccredited || company.publicScrapeData?.bbb_accredited)
      : false,
  };
}
