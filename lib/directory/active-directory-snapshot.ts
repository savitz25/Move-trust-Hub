import { localMoverToCompany } from '@/lib/directory/local-mover-to-company';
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
 * - interstate scope for a record with no USDOT;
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
  const hasUsdot = Boolean((mover.usdotNumber || '').replace(/\D/g, ''));
  return {
    ...base,
    overallRating: 0,
    reviewCount: null,
    ratingBreakdown: EMPTY_RATING_BREAKDOWN,
    bbbRating: 'NR',
    bbbAccredited: false,
    fmcsaComplaints: 0,
    fmcsaComplaintsRecorded: false,
    fmcsaShipments: 0,
    fmcsaSafetyRating: 'Not Rated',
    authorityActive: null,
    outOfService: undefined,
    usdotStatus: null,
    isVerified: false,
    serviceScope: hasUsdot ? 'interstate' : null,
  };
}
