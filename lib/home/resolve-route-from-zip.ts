import 'server-only';

import { hasConfirmedInterstateAuthority } from '@/lib/fmcsa/interstate-authority';
import { prepareCompaniesForDirectoryClient } from '@/lib/directory/directory-client-payload';
import { getUnifiedDirectoryCompanies } from '@/lib/directory/unified-directory';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import {
  resolveCountyFromCoords,
  type CensusCountyHit,
} from '@/lib/geo/resolve-county-from-coords';
import {
  appendZipQuery,
  resolveLocalMoversHref,
  type CountyMatchMethod,
} from '@/lib/home/resolve-local-movers-href';
import { applyShopperBrand } from '@/lib/companies/shopper-brand';
import {
  backfillDeniesHouseholdGoodsMotorCarrier,
  hasBackfilledHouseholdGoodsMotorCarrier,
} from '@/lib/fmcsa/hhg-authority-backfill';
import {
  fmcsaComplaintsOnFile,
  servesStateOnFile,
  yearsOnFile,
  type HouseholdGoodsEvidence,
  type MoverCoverageTier,
  type RankedCompany,
} from '@/lib/home/rank-movers-for-route';
import type { Company } from '@/types';
import { isContainedPublicCompany } from '@/lib/verification/identity-hold';
import type { RatingProvenance } from '@/lib/verification/rating-provenance';

export type { CountyMatchMethod };
export {
  matchCensusToLocalCounty,
  resolveLocalMoversHref,
} from '@/lib/home/resolve-local-movers-href';

export type HomeRouteMover = {
  slug: string;
  name: string;
  headquarters: string;
  overallRating: number;
  /** Null when no review count is on file. Zero is an explicit zero. */
  reviewCount: number | null;
  reputationScore: number;
  isVerified: boolean;
  usdotNumber: string;
  mcNumber: string;
  entityType?: string | null;
  shortDescription: string;
  services: string[];
  /** local (county) → state → national for shortlist ranking UI */
  coverageTier?: MoverCoverageTier;
  /** Fact that confirmed household-goods eligibility for this shortlist. */
  householdGoodsEvidence?: HouseholdGoodsEvidence | null;
  /** SAFER HHG audit, cargo, reviewed SAFER, or the FL/NJ SAFER licensing backfill. Not the default gate. */
  householdGoodsAuthorityOnFile?: boolean;
  /** Named review source. A catalog rating without this stays off the card. */
  ratingProvenance?: RatingProvenance | null;
  /**
   * Miles from the pickup point to the headquarters city, for display. Null when
   * unknown or only county-level (the list is still ordered by the county estimate).
   */
  pickupMiles?: number | null;
  /** Record says it serves the destination state. Null when not on file or no destination. */
  servesDestinationState?: boolean | null;
  /** Years in business on file. Null when not on file. */
  yearsOnFile?: number | null;
  /** FMCSA complaints on file (last 2 years). Null when FMCSA was never checked. */
  fmcsaComplaints?: number | null;
};

/** Movers sent per route. The wizard filters this pool on the page. */
export const ROUTE_MOVER_POOL = 30;

export type HomeRouteResult = {
  from: UsZipPlace;
  to: UsZipPlace | null;
  moversHref: string;
  directoryHref: string;
  calculatorHref: string;
  localAreaLabel: string;
  topMovers: HomeRouteMover[];
  /** Companies on file that are not confirmed household-goods movers. */
  extraMovers: HomeRouteMover[];
  /** How many of those companies are on file for this pickup. */
  hiddenOnFile: number;
  /** How the county page was chosen (analytics / debugging). */
  countyMatchMethod?: CountyMatchMethod;
};

export function toHomeRouteMover(
  company: Company,
  coverageTier?: MoverCoverageTier
): HomeRouteMover {
  const shown = applyShopperBrand(company);
  return {
    slug: shown.slug,
    name: shown.name,
    headquarters: company.headquarters,
    overallRating: company.overallRating,
    reviewCount: company.reviewCount,
    reputationScore: company.reputationScore,
    isVerified: company.isVerified,
    usdotNumber: company.usdotNumber,
    mcNumber: company.mcNumber,
    entityType: company.entityType ?? null,
    shortDescription: company.shortDescription,
    services: (company.services || []).slice(0, 2),
    coverageTier,
    ratingProvenance: company.ratingProvenance ?? null,
  };
}

/**
 * "Has household-goods authority" filter fact. With a SAFER HHG audit on file, the audit
 * must say authorized and no other source may contradict it.
 */
export function householdGoodsAuthorityOnFile(company: RankedCompany): boolean {
  if (company.saferHhgAuditCategory != null) {
    return (
      company.saferHhgAuditCategory === 'authorized_hhg_mover' &&
      company.authorityActive !== false &&
      company.householdGoodsCargoListed !== false &&
      !backfillDeniesHouseholdGoodsMotorCarrier(company.usdotNumber)
    );
  }
  return (
    // A cargo listing is not authority, so it counts only with active authority on file.
    (company.householdGoodsEvidence === 'fmcsa_cargo' && hasConfirmedInterstateAuthority(company)) ||
    company.householdGoodsEvidence === 'reviewed_safer' ||
    hasBackfilledHouseholdGoodsMotorCarrier(company.usdotNumber)
  );
}

/** Shortlist mover with the facts the wizard filters on. */
export function toRouteShortlistMover(
  company: RankedCompany,
  to: UsZipPlace | null,
  currentYear: number
): HomeRouteMover {
  return {
    ...toHomeRouteMover(company, company.coverageTier),
    householdGoodsEvidence: company.householdGoodsEvidence,
    householdGoodsAuthorityOnFile: householdGoodsAuthorityOnFile(company),
    pickupMiles:
      typeof company.pickupMiles === 'number' && Number.isFinite(company.pickupMiles)
        ? Math.round(company.pickupMiles * 10) / 10
        : null,
    servesDestinationState: to?.stateCode ? servesStateOnFile(company, to.stateCode) : null,
    yearsOnFile: yearsOnFile(company, currentYear),
    fmcsaComplaints: fmcsaComplaintsOnFile(company),
  };
}

/**
 * Shortlist for a state-only pickup (no ZIP, city, or county). Movers are the
 * same set the ZIP route uses, minus the county tier: pickup-state movers, then
 * national carriers, in name order. Interstate routes keep interstate authority.
 */
export async function buildStateRouteResult(
  from: UsZipPlace,
  to: UsZipPlace | null
): Promise<HomeRouteResult> {
  const all = prepareCompaniesForDirectoryClient(await getUnifiedDirectoryCompanies()).filter(
    isContainedPublicCompany
  );
  const { collectShortlist } = await import('@/lib/home/rank-movers-for-route');
  const interstate = Boolean(to && to.stateCode !== from.stateCode);
  const pools = collectShortlist(all, from, null, {
    perTierLimit: 40,
    interstate,
  });
  const year = new Date().getFullYear();
  const topMovers = pools.confirmed.map((c) => toRouteShortlistMover(c, to, year));
  const extraMovers = pools.hidden.slice(0, 80).map((c) => toRouteShortlistMover(c, to, year));

  return {
    from,
    to,
    moversHref: `/local-movers/${from.stateSlug}`,
    directoryHref: `/companies?search=${encodeURIComponent(from.stateName)}`,
    calculatorHref: '/moving-calculator',
    localAreaLabel: from.stateName,
    topMovers,
    extraMovers,
    hiddenOnFile: pools.hidden.length,
  };
}

export async function buildHomeRouteResult(
  from: UsZipPlace,
  to: UsZipPlace | null
): Promise<HomeRouteResult> {
  let census: CensusCountyHit | null = null;
  try {
    census = await resolveCountyFromCoords(from.lat, from.lng);
  } catch {
    census = null;
  }

  const local = resolveLocalMoversHref(from, census);
  const moversHref = appendZipQuery(local.href, from.zip, to?.zip ?? null);
  const directoryHref = `/companies?search=${encodeURIComponent(from.city)}`;

  const calcParams = new URLSearchParams();
  calcParams.set('fromZip', from.zip);
  if (to) calcParams.set('toZip', to.zip);
  calcParams.set('fromCity', from.city);
  calcParams.set('toCity', to?.city ?? '');
  const calculatorHref = `/moving-calculator?${calcParams.toString()}`;

  const all = prepareCompaniesForDirectoryClient(
    await getUnifiedDirectoryCompanies()
  ).filter(isContainedPublicCompany);

  // Prefer companies assigned to this county when available (true "local" set).
  let localSlugs: Set<string> | undefined;
  if (local.county) {
    try {
      const { getApprovedMoversForCounty } = await import(
        '@/lib/local-movers/approved-county-movers'
      );
      const approved = await getApprovedMoversForCounty(
        from.stateSlug,
        local.county.slug
      );
      if (approved.length) {
        localSlugs = new Set(
          approved
            .map((m) => m.profileSlug)
            .filter((slug): slug is string => Boolean(slug))
        );
      }
    } catch {
      localSlugs = undefined;
    }
  }

  const { collectShortlist } = await import('@/lib/home/rank-movers-for-route');
  const interstate = Boolean(to && to.stateCode !== from.stateCode);
  const pools = collectShortlist(all, from, local.county, {
    perTierLimit: 40,
    localSlugs,
    interstate,
  });

  const year = new Date().getFullYear();
  const topMovers = pools.confirmed.map((c) => toRouteShortlistMover(c, to, year));
  const extraMovers = pools.hidden.slice(0, 80).map((c) => toRouteShortlistMover(c, to, year));

  return {
    from,
    to,
    moversHref,
    directoryHref,
    calculatorHref,
    localAreaLabel: local.label,
    topMovers,
    extraMovers,
    hiddenOnFile: pools.hidden.length,
    countyMatchMethod: local.method,
  };
}
