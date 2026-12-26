import 'server-only';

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
import type { MoverCoverageTier } from '@/lib/home/rank-movers-for-route';
import {
  classifyShortlistAuthority,
  interstateSaferEvidence,
  interstateSaferNote,
} from '@/lib/home/shortlist-authority';
import { buildFmcsaSaferUrl } from '@/lib/trust/license-verification';
import type { Company } from '@/types';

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
  reviewCount: number;
  reputationScore: number;
  isVerified: boolean;
  usdotNumber: string;
  mcNumber: string;
  shortDescription: string;
  services: string[];
  /** local (county) → state → national for shortlist ranking UI */
  coverageTier?: MoverCoverageTier;
  entityType?: string | null;
  authorityNote?: string;
  shortlistRole?: 'carrier' | 'broker' | 'saved';
  saferUrl?: string | null;
};

export type HomeRouteResult = {
  from: UsZipPlace;
  to: UsZipPlace | null;
  moversHref: string;
  directoryHref: string;
  calculatorHref: string;
  localAreaLabel: string;
  topMovers: HomeRouteMover[];
  /** Active interstate brokers, kept separate from carriers. */
  brokerMovers?: HomeRouteMover[];
  /** Pickup companies whose authority could not be confirmed from stored evidence. */
  unconfirmedAuthorityCount?: number;
  /** How the county page was chosen (analytics / debugging). */
  countyMatchMethod?: CountyMatchMethod;
};

export function toHomeRouteMover(
  company: Company,
  coverageTier?: MoverCoverageTier,
  interstate = false
): HomeRouteMover {
  const safer = interstate ? interstateSaferEvidence(company) : null;
  const saferNote = interstate ? interstateSaferNote(company) : null;
  return {
    slug: company.slug,
    name: company.name,
    headquarters: company.headquarters,
    overallRating: company.overallRating,
    reviewCount: company.reviewCount,
    reputationScore: company.reputationScore,
    isVerified: company.isVerified,
    usdotNumber: company.usdotNumber,
    mcNumber: company.mcNumber,
    shortDescription: company.shortDescription,
    services: (company.services || []).slice(0, 2),
    coverageTier,
    entityType: company.entityType ?? null,
    authorityNote: saferNote ?? classifyShortlistAuthority(company).note,
    shortlistRole: safer?.category === 'hhg-broker' ? 'broker' : 'carrier',
    saferUrl: safer ? safer.url || buildFmcsaSaferUrl(company.usdotNumber) : null,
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
  const all = prepareCompaniesForDirectoryClient(await getUnifiedDirectoryCompanies());
  const { rankMoversForPickup, countUnconfirmedPickupAuthority } = await import(
    '@/lib/home/rank-movers-for-route'
  );
  const interstate = Boolean(to && to.stateCode !== from.stateCode);
  const ranked = rankMoversForPickup(all, from, null, {
    interstate,
    order: 'name',
  });
  const brokers = interstate
    ? rankMoversForPickup(all, from, null, {
        interstate,
        order: 'name',
        role: 'broker',
      })
    : [];

  return {
    from,
    to,
    moversHref: `/local-movers/${from.stateSlug}`,
    directoryHref: `/companies?search=${encodeURIComponent(from.stateName)}`,
    calculatorHref: '/moving-calculator',
    localAreaLabel: from.stateName,
    topMovers: ranked.map((c) => toHomeRouteMover(c, c.coverageTier, interstate)),
    brokerMovers: brokers.map((c) => toHomeRouteMover(c, c.coverageTier, interstate)),
    unconfirmedAuthorityCount: countUnconfirmedPickupAuthority(all, from, interstate),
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
  );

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

  const { rankMoversForPickup, countUnconfirmedPickupAuthority } = await import(
    '@/lib/home/rank-movers-for-route'
  );
  const interstate = Boolean(to && to.stateCode !== from.stateCode);
  const ranked = rankMoversForPickup(all, from, local.county, {
    localSlugs,
    interstate,
    order: 'proximity',
  });
  const brokers = interstate
    ? rankMoversForPickup(all, from, local.county, {
        localSlugs,
        interstate,
        order: 'proximity',
        role: 'broker',
      })
    : [];

  const topMovers = ranked.map((c) => toHomeRouteMover(c, c.coverageTier, interstate));

  return {
    from,
    to,
    moversHref,
    directoryHref,
    calculatorHref,
    localAreaLabel: local.label,
    topMovers,
    brokerMovers: brokers.map((c) => toHomeRouteMover(c, c.coverageTier, interstate)),
    unconfirmedAuthorityCount: countUnconfirmedPickupAuthority(all, from, interstate),
    countyMatchMethod: local.method,
  };
}
