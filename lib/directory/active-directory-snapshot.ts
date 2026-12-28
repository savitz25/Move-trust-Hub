import { localMoverToCompany } from '@/lib/directory/local-mover-to-company';
import type { ServiceType } from '@/types';
import type { LocalMover } from '@/lib/local-movers/types';
import type { Company } from '@/types';

/**
 * data/active-directory-movers.ts is a bundled snapshot of Supabase `companies` rows,
 * written by scripts/rebuild-state-from-active-db.ts (Texas run, 445 records). Each record
 * copies overall_rating, review_count, bbb_rating, fmcsa_safety_rating and the first
 * comma part of headquarters from the row as it stood when the file was generated. It is
 * not dated, has no source per field, and is not refreshed.
 *
 * It exists so movers on county pages are also findable on /companies. On a USDOT or slug
 * match the live row supplies identity and authority (mergeDirectoryCompanies). A record
 * with no live match is published from the snapshot alone.
 *
 * What the snapshot can support, and so what it may publish:
 * - name, profile slug, services, specialties, short description: the listing itself;
 * - USDOT and MC as listed identifiers, which the live row replaces on a match.
 *
 * Withheld until a current source confirms them:
 * - rating, review count and star counts (stored columns, many copied from Google Places);
 * - BBB grade and accreditation (column grades the BBB never confirmed);
 * - complaint counts and shipments (the converter used to set 1,000 shipments);
 * - authority, out-of-service, USDOT status and the verified flag. The directory used to
 *   mark every snapshot record ACTIVE and verified, including 308 with no USDOT;
 * - interstate scope: a listed USDOT or MC number does not show interstate authority;
 * - for a record no live row matches (withholdUnmatchedListing): the USDOT and MC, the
 *   Carrier or Broker role tags and the default "Continental US" coverage. The numbers only
 *   find the live row. 6 records carry a van line's USDOT (for example "A.C. White Transfer
 *   & Storage" with Atlas Van Lines' 125550), so a listed number is not evidence that the
 *   business holds it, or the authority of a reviewed SAFER snapshot for that number;
 * - a city that is a street fragment ("1743 US-9"): an address piece, not a city.
 */

const EMPTY_RATING_BREAKDOWN: Company['ratingBreakdown'] = {
  fiveStar: 0,
  fourStar: 0,
  threeStar: 0,
  twoStar: 0,
  oneStar: 0,
};

/** A street fragment such as "1743 US-9" or "6600 Sunset Blvd Ste 227". */
function isStreetFragment(city: string): boolean {
  return /^\s*\d/.test(city);
}

export function snapshotMoverToDirectoryCompany(mover: LocalMover): Company {
  const city = (mover.city || '').trim();
  const base = localMoverToCompany({
    ...mover,
    city: city && !isStreetFragment(city) ? city : '',
  });
  return {
    ...base,
    overallRating: 0,
    reviewCount: null,
    ratingBreakdown: EMPTY_RATING_BREAKDOWN,
    bbbRating: 'NR',
    bbbAccredited: false,
    fmcsaComplaints: 0,
    fmcsaComplaintsRecorded: false,
    fmcsaShipments: null,
    fmcsaSafetyRating: 'Not Rated',
    authorityActive: null,
    outOfService: null,
    usdotStatus: null,
    isVerified: false,
    serviceScope: null,
  };
}

const OPERATING_ROLE_TAGS = new Set<ServiceType>(['Carrier', 'Broker', 'Carrier / Broker']);

/**
 * A catalog record that no live company row matched, as published: the listing only.
 * No identifier, role, coverage, cargo, audit, authority or volume. A local-only catalog
 * entry keeps its intrastate scope, so it stays on same-state routes and state filters.
 */
export function withholdUnmatchedListing(company: Company): Company {
  return {
    ...company,
    usdotNumber: '',
    mcNumber: '',
    entityType: null,
    services: (company.services ?? []).filter((service) => !OPERATING_ROLE_TAGS.has(service)),
    coverage: '' as Company['coverage'],
    coverageListed: false,
    serviceScope: company.serviceScope === 'intrastate' ? 'intrastate' : null,
    authorityActive: null,
    outOfService: null,
    usdotStatus: null,
    isVerified: false,
    householdGoodsCargoListed: null,
    saferHhgAuditCategory: null,
    fmcsaRaw: null,
    fmcsaShipments: null,
    fmcsaComplaints: 0,
    fmcsaComplaintsRecorded: false,
    catalogListingOnly: true,
  };
}
