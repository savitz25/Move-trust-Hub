import { extractContactFromFmcsaRaw } from '@/lib/fmcsa/company-from-row';
import type { Company } from '@/types';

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

export const CONTACT_SOURCE_NOTE =
  'Public contact details from FMCSA records and the company website.';

export function isGooglePlacesPersistAllowed(): boolean {
  return process.env.ALLOW_GOOGLE_PLACES_PERSIST === 'true';
}

/** Official Maps URL. No place ID → no link. */
export function googleMapsReviewsUrl(
  companyName: string,
  placeId: string | null | undefined
): string | null {
  const id = placeId?.trim();
  if (!id) return null;
  const query = encodeURIComponent(companyName.trim() || 'moving company');
  return `https://www.google.com/maps/search/?api=1&query=${query}&query_place_id=${encodeURIComponent(id)}`;
}

export function bbbCompanySearchUrl(companyName: string): string {
  return `https://www.bbb.org/search?find_text=${encodeURIComponent(companyName.trim())}`;
}

/**
 * Address and phone from FMCSA records plus the company website.
 * Stored phone/street columns may already hold Places values from mapRow,
 * so they are not used as a fallback.
 */
export function contactCompanyFromHeldRecords(company: {
  name: string;
  fmcsaRaw?: unknown;
  physicalAddress?: string | null;
  headquarters?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  googleData?: { phone?: string | null; formatted_address?: string | null } | null;
}): Pick<Company, 'name' | 'physicalAddress' | 'headquarters' | 'phone' | 'email' | 'website'> {
  const fmcsa = extractContactFromFmcsaRaw(company.fmcsaRaw);
  return {
    name: company.name,
    physicalAddress: fmcsa.physicalAddress || company.headquarters?.trim() || null,
    headquarters: company.headquarters ?? null,
    phone: fmcsa.phone || null,
    email: company.email ?? null,
    website: company.website ?? null,
  };
}
