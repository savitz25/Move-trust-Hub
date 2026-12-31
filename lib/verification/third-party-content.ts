import { extractContactFromFmcsaRaw } from '@/lib/fmcsa/company-from-row';
import type { GooglePlacesData } from '@/lib/verification/types';

/**
 * MOVE-THIRD-PARTY-DATA-001
 *
 * Stored Google Places snapshots (rating, review count, reviewer cards, photos,
 * formatted address, phone) stay in the database until the founder decides.
 * Public pages hide them while this switch is false. The place ID may still be
 * stored and used to build an outbound Maps link.
 *
 * Stored BBB grades are not shown. Profiles keep one outbound BBB name-search
 * link. Official BBB API refresh is disabled (MOVE-REMOVE-BBB-API-001).
 */
export const SHOW_STORED_GOOGLE_PLACES_CONTENT = false;

/** Kept so #307 / #300 compare-client still compiles. Public display stays off. */
export const SHOW_SCRAPED_BBB_CONTENT = false;

/** Code switch. An environment variable cannot turn Places fetches or writes back on. */
export const GOOGLE_PLACES_INGESTION_ENABLED = false;

export const GOOGLE_PLACES_INGESTION_DISABLED_REASON =
  'Google Places ingestion is disabled (MOVE-GOOGLE-COMPLIANCE-001B).';

const MATCHED_PLACE_ID = /^[A-Za-z0-9_-]{10,}$/;

export function isGooglePlacesIngestionEnabled(): boolean {
  return GOOGLE_PLACES_INGESTION_ENABLED;
}

export const CONTACT_SOURCE_NOTE =
  'Public contact details from FMCSA records and the company website.';

export function isGooglePlacesPersistAllowed(): boolean {
  return process.env.ALLOW_GOOGLE_PLACES_PERSIST === 'true';
}

/** Official Maps URL. No place ID → no link. */
/**
 * Documented Search URL: query is required, and query_place_id wins when Google
 * recognizes it. The query is the company name we already hold. It is not a
 * Google display name or formatted address.
 * https://developers.google.com/maps/documentation/urls/get-started
 */
export function googleMapsReviewsUrl(
  companyName: string,
  placeId: string | null | undefined
): string | null {
  const id = placeId?.trim() ?? '';
  const name = companyName.trim();
  if (!name || !MATCHED_PLACE_ID.test(id)) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}&query_place_id=${encodeURIComponent(id)}`;
}

/** New-row storage only. Does not rewrite an existing google_data value. */
export function placeIdOnlyGoogleData(
  data: GooglePlacesData | null | undefined
): GooglePlacesData | null {
  const id = data?.place_id?.trim() ?? '';
  if (!MATCHED_PLACE_ID.test(id)) return null;
  return {
    source: 'google_places_api',
    place_id: id,
    name: null,
    rating: null,
    review_count: null,
    formatted_address: null,
    website_url: null,
    phone: null,
    review_snippets: [],
    last_fetched: data?.last_fetched || new Date(0).toISOString(),
    status: 'skipped',
  };
}

export function bbbCompanySearchUrl(companyName: string): string {
  return `https://www.bbb.org/search?find_text=${encodeURIComponent(companyName.trim())}`;
}

/**
 * Founder-approved contact that did not come from Google Places.
 * Keyed by `companies.id`. Stored `phone` and `website` columns stay unused
 * for every other row, because those columns can still hold historical Places
 * values (MOVE-THIRD-PARTY-DATA-001 / MOVE-GOOGLE-COMPLIANCE-001B).
 *
 * GO MTH-ADD-ALS-PROF-4252412-PHONE. Al's Professional Moving LLC was added
 * by hand with `fmcsa_raw` null. The street, primary phone, and website were
 * verified on FMCSA SAFER, CA BHGS, and the company site. The 800 number is
 * business-supplied from that site and is not an FMCSA phone.
 */
export type VerifiedNonPlacesContactOverride = {
  physicalAddress: string;
  phone: string;
  website: string;
  businessSuppliedPhone: string;
};

export const VERIFIED_NON_PLACES_CONTACT_OVERRIDES: Readonly<
  Record<string, VerifiedNonPlacesContactOverride>
> = {
  'usdot-4252412': {
    physicalAddress: '2438 SWEET RAIN WAY, CORONA, CA 92881',
    phone: '(951) 454-2903',
    website: 'https://alsprofessionalmoving.com/',
    businessSuppliedPhone: '(800) 949-2139',
  },
};

export type HeldContact = {
  name: string;
  physicalAddress: string | null;
  headquarters: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  businessSuppliedPhone: string | null;
};

/**
 * Address and phone from FMCSA records plus a founder-approved website.
 * Stored phone/street columns may already hold Places values from mapRow,
 * so they are not used as a fallback.
 */
export function contactCompanyFromHeldRecords(company: {
  id?: string | null;
  name: string;
  fmcsaRaw?: unknown;
  physicalAddress?: string | null;
  headquarters?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  googleData?: { phone?: string | null; formatted_address?: string | null } | null;
}): HeldContact {
  const fmcsa = extractContactFromFmcsaRaw(company.fmcsaRaw);
  const override = VERIFIED_NON_PLACES_CONTACT_OVERRIDES[company.id?.trim() ?? ''];
  return {
    name: company.name,
    physicalAddress:
      override?.physicalAddress || fmcsa.physicalAddress || company.headquarters?.trim() || null,
    headquarters: company.headquarters ?? null,
    phone: override?.phone || fmcsa.phone || null,
    email: null,
    website: override?.website ?? null,
    businessSuppliedPhone: override?.businessSuppliedPhone ?? null,
  };
}
