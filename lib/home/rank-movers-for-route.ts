import { haversineMiles } from '@/lib/destinations/hub-proximity';
import { markets } from '@/lib/destinations/markets';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import type { LocalCounty } from '@/lib/local-movers/types';
import {
  isActiveInterstateBroker,
  isActiveInterstateCarrier,
  type SaferLookup,
} from '@/lib/home/shortlist-authority';
import type { Company } from '@/types';

export type MoverCoverageTier = 'local' | 'state' | 'national';

const TIER_ORDER: Record<MoverCoverageTier, number> = {
  local: 0,
  state: 1,
  national: 2,
};

const NATIONAL_COVERAGE = new Set([
  'All 50 States',
  'Continental US',
]);

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/\bst\.\b/g, 'saint')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function hqInState(hq: string, place: UsZipPlace): boolean {
  const h = hq.toLowerCase();
  const code = place.stateCode.toLowerCase();
  const name = place.stateName.toLowerCase();
  return (
    h.includes(`, ${code}`) ||
    h.endsWith(` ${code}`) ||
    h.includes(` ${code} `) ||
    h.includes(name)
  );
}

/**
 * Classify a directory company relative to the pickup place/county.
 * Local = same county (or city seat in that county); state = same state; else national.
 */
export function classifyMoverCoverage(
  company: Company,
  place: UsZipPlace,
  county: LocalCounty | null,
  localSlugs?: ReadonlySet<string>
): MoverCoverageTier {
  if (localSlugs?.has(company.slug)) return 'local';

  const hq = company.headquarters || '';
  const hqNorm = normalize(hq);
  const city = normalize(place.city);

  // County and seat names repeat across states (Essex is NJ, MA, and VT).
  // A local match has to be in the pickup state.
  if (county && hqInState(hq, place)) {
    const countyBase = normalize(county.name.replace(/ county$/i, ''));
    const seat = county.seat ? normalize(county.seat) : '';
    if (countyBase && hqNorm.includes(countyBase)) return 'local';
    if (seat && hqNorm.includes(seat)) return 'local';
  }

  // City in HQ + same state → treat as local to the metro/county market
  if (city && hqNorm.includes(city) && hqInState(hq, place)) {
    return 'local';
  }

  if (hqInState(hq, place)) return 'state';

  const coverage = String(company.coverage || '');
  if (NATIONAL_COVERAGE.has(coverage)) return 'national';

  return 'national';
}

export type RankedCompany = Company & { coverageTier: MoverCoverageTier };

/**
 * Interstate shortlist authority from a confirmed FMCSA SAFER household-goods lookup.
 * A USDOT or MC number, serviceScope, or stored licensing flags are not proof.
 */
export function hasInterstateAuthority(company: Company): boolean {
  return isActiveInterstateCarrier(company);
}

export function isNationalCarrier(company: Company): boolean {
  return NATIONAL_COVERAGE.has(String(company.coverage || ''));
}

const MOVER_WORDS =
  /\b(movers?|moving|van\s+lines|relocation|relocators?|hauling|household\s+goods|storage)\b/i;
const NOT_HOUSEHOLD_GOODS =
  /\b(caf[eé]s?|coffee\s+shop|coffeehouse|restaurants?|baker(?:y|ies)|bistros?|pizzerias?|pizza|salons?|boutiques?|galleries|gallery|fine\s+arts|furniture|dentists?|dental|realty|real\s+estate|law\s+firm|attorneys?)\b/i;

function companySignals(company: Company): string {
  return [company.name, ...(company.services ?? []), ...(company.specialties ?? [])].join(' ');
}

/**
 * Household-goods movers stay on the shortlist. A furniture store, cafe, or
 * other named business does not, even when a directory template calls it a carrier.
 * A mover word in the name keeps a company ("Furniture Movers", "Moving Cafe").
 */
export function isHouseholdGoodsShortlistEntity(company: Company): boolean {
  const name = company.name || '';
  if (MOVER_WORDS.test(name)) return true;
  const signals = companySignals(company);
  if (NOT_HOUSEHOLD_GOODS.test(signals)) return false;
  const services = (company.services ?? []).map((service) => String(service).toLowerCase());
  if (services.length > 0 && services.every((service) => /auto\s*transport/.test(service))) {
    return false;
  }
  return true;
}

function normalizeCity(value: string): string {
  return value
    .toLowerCase()
    .replace(/\bst\.\b/g, 'saint')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseHeadquarters(headquarters: string): { city: string; stateCode: string } | null {
  const match = headquarters.trim().match(/^(.+?),\s*([A-Za-z]{2})(?:\s+\d{5}(?:-\d{4})?)?$/);
  if (!match) return null;
  return { city: match[1].trim(), stateCode: match[2].toUpperCase() };
}

let cityPoints: Map<string, { lat: number; lng: number }> | null = null;

function pointForCity(city: string, stateCode: string): { lat: number; lng: number } | null {
  if (!cityPoints) {
    cityPoints = new Map();
    for (const market of markets) {
      if (market.isClusterParent) continue;
      if (!Number.isFinite(market.lat) || !Number.isFinite(market.lng)) continue;
      const key = `${normalizeCity(market.displayName)}|${String(market.stateCode || '').toUpperCase()}`;
      if (!cityPoints.has(key)) {
        cityPoints.set(key, { lat: market.lat, lng: market.lng });
      }
    }
  }
  return cityPoints.get(`${normalizeCity(city)}|${stateCode.toUpperCase()}`) ?? null;
}

/** Miles from the pickup place to the company's headquarters city. Null when unknown. */
export function pickupDistanceMiles(company: Company, place: UsZipPlace): number | null {
  if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng) || !place.city?.trim()) return null;
  const parsed = parseHeadquarters(company.headquarters || '');
  if (!parsed) return null;
  if (
    normalizeCity(parsed.city) === normalizeCity(place.city) &&
    parsed.stateCode === place.stateCode.toUpperCase()
  ) {
    return 0;
  }
  const point = pointForCity(parsed.city, parsed.stateCode);
  if (!point) return null;
  return haversineMiles(place, point);
}

/**
 * Pickup-state companies stay. Other states stay only when they publish
 * national coverage. Interstate routes also require interstate authority,
 * so a neighboring intrastate mover is not listed as if it served the pickup.
 */
export function servesPickupShortlist(
  company: Company,
  place: UsZipPlace,
  interstate: boolean,
  lookup?: SaferLookup
): boolean {
  const inPickup = hqInState(company.headquarters || '', place);
  const national = isNationalCarrier(company);
  if (!inPickup && !national) return false;
  if (!interstate) return true;
  return isActiveInterstateCarrier(company, lookup);
}

/** Brokers stay off the carrier list. Interstate broker authority needs a confirmed SAFER household-goods broker line. */
export function servesPickupBrokerShortlist(
  company: Company,
  place: UsZipPlace,
  interstate: boolean,
  lookup?: SaferLookup
): boolean {
  const inPickup = hqInState(company.headquarters || '', place);
  const national = isNationalCarrier(company);
  if (!inPickup && !national) return false;
  if (!interstate) return false;
  return isActiveInterstateBroker(company, lookup);
}

/**
 * Order movers for a shortlist. This is not a ranking and not a score.
 * ZIP and city routes: local, then statewide, then national, and closest to
 * the pickup area first inside each group.
 * State-only routes: pickup-state movers, then national carriers, by name
 * inside each group.
 * Returns unique household-goods movers. Pass `limit` to cap the list;
 * omit it to return every eligible company.
 */
export function rankMoversForPickup(
  companies: Company[],
  place: UsZipPlace,
  county: LocalCounty | null,
  options?: {
    limit?: number;
    /** Company slugs known to serve this county (assignments). */
    localSlugs?: ReadonlySet<string>;
    /** Origin state differs from destination state. */
    interstate?: boolean;
    /** proximity for ZIP/city. name for a state-only pickup. */
    order?: 'proximity' | 'name';
    /** carriers (default) or brokers. Brokers are never mixed into the carrier list. */
    role?: 'carrier' | 'broker';
    /** Test-only SAFER lookup. Production uses reviewed snapshots. */
    saferLookup?: SaferLookup;
  }
): RankedCompany[] {
  const limit = options?.limit;
  const role = options?.role ?? 'carrier';
  const localSlugs = options?.localSlugs;
  const interstate = options?.interstate === true;
  const byProximity =
    options?.order === 'proximity' ||
    (options?.order !== 'name' &&
      Boolean(place.city?.trim()) &&
      Number.isFinite(place.lat) &&
      Number.isFinite(place.lng));

  const ranked: RankedCompany[] = companies
    .filter((c) => {
      if (!isHouseholdGoodsShortlistEntity(c)) return false;
      if (role === 'broker') return servesPickupBrokerShortlist(c, place, interstate, options?.saferLookup);
      return servesPickupShortlist(c, place, interstate, options?.saferLookup);
    })
    .map((c) => ({
    ...c,
    coverageTier: classifyMoverCoverage(c, place, county, localSlugs),
  }));

  ranked.sort((a, b) => {
    const tierDiff = TIER_ORDER[a.coverageTier] - TIER_ORDER[b.coverageTier];
    if (tierDiff !== 0) return tierDiff;
    if (byProximity) {
      const left = pickupDistanceMiles(a, place);
      const right = pickupDistanceMiles(b, place);
      if (left != null && right != null && Math.abs(left - right) > 0.05) return left - right;
      if (left != null && right == null) return -1;
      if (left == null && right != null) return 1;
    }
    return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });

  const seen = new Set<string>();
  const out: RankedCompany[] = [];
  for (const c of ranked) {
    if (seen.has(c.slug)) continue;
    seen.add(c.slug);
    out.push(c);
    if (limit != null && out.length >= limit) break;
  }
  return out;
}

/** Pickup-state companies whose interstate authority cannot be confirmed. */
export function countUnconfirmedPickupAuthority(
  companies: Company[],
  place: UsZipPlace,
  interstate: boolean,
  lookup?: SaferLookup
): number {
  if (!interstate) return 0;
  const seen = new Set<string>();
  let count = 0;
  for (const company of companies) {
    if (!isHouseholdGoodsShortlistEntity(company)) continue;
    const inPickup = hqInState(company.headquarters || '', place);
    const national = isNationalCarrier(company);
    if (!inPickup && !national) continue;
    if (isActiveInterstateCarrier(company, lookup) || isActiveInterstateBroker(company, lookup)) continue;
    if (seen.has(company.slug)) continue;
    seen.add(company.slug);
    count += 1;
  }
  return count;
}

export function tierLabel(
  tier: MoverCoverageTier,
  place: UsZipPlace,
  county: LocalCounty | null
): string {
  switch (tier) {
    case 'local':
      return county
        ? `Local · ${county.name}, ${place.stateCode}`
        : `Local · ${place.city}, ${place.stateCode}`;
    case 'state':
      return `Statewide · ${place.stateName}`;
    case 'national':
      return 'National carriers';
  }
}