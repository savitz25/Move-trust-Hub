import { scoreCountyQuality } from '@/lib/local-movers/county-quality-score';
import {
  countExplicitCountyMovers,
  getMoversForCounty,
} from '@/lib/local-movers/index';
import {
  MIN_LOCAL_OR_LICENSED_MOVERS,
  countQualifyingCountyMovers,
  listedCountyMovers,
} from '@/lib/seo/unique-local-movers';
// MIN_LOCAL_OR_LICENSED_MOVERS stays exported for older callers. Indexability
// itself requires one qualifying mover, not three.
import { hasAttributableCountyReviews } from '@/lib/trust/verified-reviews';
import type { LocalCounty, LocalMover } from '@/lib/local-movers/types';

export type CountyIndexTier = 'index' | 'noindex';

export type CountyIndexDecision = {
  tier: CountyIndexTier;
  reason: string;
  /** Phase 3 SEO product tier when scored */
  seoTier?: 1 | 2 | 3;
  qualityScore?: number;
};

/**
 * Counties need 3+ movers based in or licensed for that county.
 * Confirmed out-of-state carriers do not count. Regional metro fallback pools do not qualify.
 */
export const MIN_EXPLICIT_MOVERS_TO_INDEX = MIN_LOCAL_OR_LICENSED_MOVERS;

/** Hard deploy stop — see scripts/lib/tier1-circuit-breaker.ts */
export const MAX_TIER1_COUNT = 400;

type CountyMoverResult = {
  county: LocalCounty;
  movers: LocalMover[];
  isRegionalFallback: boolean;
};

/**
 * Indexability via Phase 3 quality score:
 * Tier 1 Premium + Tier 2 Standard → index
 * Tier 3 Development → noindex, follow
 */
export function evaluateCountyIndexabilityFromResult(
  stateSlug: string,
  countySlug: string,
  result: CountyMoverResult | null
): CountyIndexDecision {
  if (!result) {
    return { tier: 'noindex', reason: 'missing_county', seoTier: 3, qualityScore: 0 };
  }

  const quality = scoreCountyQuality({
    stateSlug,
    countySlug,
    county: result.county,
    movers: result.movers,
    isRegionalFallback: result.isRegionalFallback,
  });

  const qualifyingMovers = countQualifyingCountyMovers(result.county, result.movers);
  // Index when at least one evidenced, publishable, qualifying mover remains.
  // Zero stays noindex. The old three-mover qualifying gate is not reapplied
  // after seed fills are removed. Premium and Standard content scores are unchanged.
  if (qualifyingMovers < 1) {
    return {
      tier: 'noindex',
      reason: 'no_qualifying_publishable_movers',
      seoTier: 3,
      qualityScore: quality.score,
    };
  }

  // Hidden out-of-state and unconfirmed cards do not count as a listing.
  if (listedCountyMovers(result.movers, result.county).length === 0) {
    return {
      tier: 'noindex',
      reason: 'no_listed_movers',
      seoTier: quality.tier,
      qualityScore: quality.score,
    };
  }

  if (!quality.indexable) {
    return {
      tier: 'noindex',
      reason: quality.reason,
      seoTier: quality.tier,
      qualityScore: quality.score,
    };
  }

  return {
    tier: 'index',
    reason: quality.reason,
    seoTier: quality.tier,
    qualityScore: quality.score,
  };
}

/** The county shows no mover card. Its list of movers based there may still have some. */
export function hasNoMoverCards(decision: CountyIndexDecision): boolean {
  return (
    decision.tier === 'noindex' &&
    (decision.reason === 'no_qualifying_publishable_movers' || decision.reason === 'no_listed_movers')
  );
}

/** One entry of the page's list of movers based in the county. */
export type BasedMover = { slug: string; name: string; city: string | null; state: string | null };

/**
 * For a county with no mover card: the movers based there count as its movers. The page must
 * still pass the same research and score checks, so a template page stays noindex.
 */
export function evaluateWithBasedMovers(
  stateSlug: string,
  countySlug: string,
  county: LocalCounty,
  based: readonly BasedMover[]
): CountyIndexDecision {
  const movers: LocalMover[] = based.map((mover) => ({
    id: mover.slug,
    name: mover.name,
    shortDescription: '',
    services: [],
    city: mover.city ?? '',
    headquartersState: mover.state ?? undefined,
  }));
  return evaluateCountyIndexabilityFromResult(stateSlug, countySlug, {
    county,
    movers,
    isRegionalFallback: false,
  });
}

/** Sync evaluator — uses seed/assignment catalog only (no Supabase approved movers). */
export function evaluateCountyIndexability(
  stateSlug: string,
  countySlug: string
): CountyIndexDecision {
  return evaluateCountyIndexabilityFromResult(
    stateSlug,
    countySlug,
    getMoversForCounty(stateSlug, countySlug)
  );
}

export function shouldIndexCounty(stateSlug: string, countySlug: string): boolean {
  return evaluateCountyIndexability(stateSlug, countySlug).tier === 'index';
}

export function shouldUseCuratedTestimonials(movers: LocalMover[]): boolean {
  return hasAttributableCountyReviews(movers);
}

/** Explicit count still used by audits */
export { countExplicitCountyMovers };
