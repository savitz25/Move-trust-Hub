import { SAFER_HHG_CONFIRMED_NON_MOVER } from '@/lib/fmcsa/household-goods-cargo';
import { hasConfirmedInterstateAuthority } from '@/lib/fmcsa/interstate-authority';
import { companyResolvesAsLocalMover } from '@/lib/companies/is-local-mover';
import { haversineMiles } from '@/lib/destinations/hub-proximity';
import { extractStateCodeFromHeadquarters, stateCodeToSlug } from '@/lib/directory/coverage-filter';
import { markets } from '@/lib/destinations/markets';
import { findReviewedSaferSnapshotForListing } from '@/lib/fmcsa/reviewed-safer-snapshots';
import { countyCentroid } from '@/lib/geo/county-centroids';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import { getUsPlaceIndex, normalizePlaceQuery } from '@/lib/geo/us-place-index';
import { localStates } from '@/lib/local-movers/states';
import type { LocalCounty } from '@/lib/local-movers/types';
import {
  ALL_US_STATE_SLUGS,
  CONTINENTAL_US_STATE_SLUGS,
  REGION_STATE_SLUGS,
} from '@/lib/map/coverage-regions';
import { getComplaintEvidence } from '@/lib/trust/profile-metrics';
import { isReviewedNationalVanLine } from '@/lib/home/national-van-lines';
import type { Company } from '@/types';

export type MoverCoverageTier = 'local' | 'state' | 'national' | 'outside';

const TIER_ORDER: Record<MoverCoverageTier, number> = {
  local: 0,
  state: 1,
  national: 2,
  outside: 3,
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
 * Local = headquarters city, or the city's own county, in the pickup state.
 * A county name inside another city ("Orange" inside "Orange Park") is not a match.
 * Statewide = every other pickup-state company, including in-state van lines.
 * National = the reviewed nationwide van-line list only, and only when the
 * headquarters is outside the pickup state. Every other out-of-state company
 * is "outside" and is sorted by miles, not treated as a national network.
 */
export function classifyMoverCoverage(
  company: Company,
  place: UsZipPlace,
  county: LocalCounty | null,
  localSlugs?: ReadonlySet<string>
): MoverCoverageTier {
  const hq = company.headquarters || '';
  const parsed = resolveHeadquarters(company, place);
  const inState = parsed
    ? parsed.stateCode === place.stateCode.toUpperCase()
    : hqInState(hq, place);
  const hqCounty =
    parsed && inState ? countyForCity(parsed.city, parsed.stateCode) : null;
  const sameCity = Boolean(
    parsed &&
      place.city?.trim() &&
      parsed.stateCode === place.stateCode.toUpperCase() &&
      normalize(parsed.city) === normalize(place.city)
  );
  const sameCounty = Boolean(
    county &&
      hqCounty &&
      normalize(hqCounty) === normalize(county.name.replace(/ county$/i, ''))
  );

  if (localSlugs?.has(company.slug) && (!hqCounty || !county || sameCounty || sameCity)) {
    return 'local';
  }

  if (inState) {
    if (sameCity || sameCounty) return 'local';
    return 'state';
  }

  if (isReviewedNationalVanLine(company)) return 'national';
  return 'outside';
}

export type RankedCompany = Company & {
  coverageTier: MoverCoverageTier;
  /** Fact that confirmed household-goods eligibility. Null for companies that are only on file. */
  householdGoodsEvidence: HouseholdGoodsEvidence | null;
  /** Approximate miles from the pickup point to the headquarters. Null when unknown. */
  pickupMiles: number | null;
  /** How pickupMiles was measured. Null when unknown. */
  pickupDistanceBasis: PickupDistanceBasis | null;
};

/**
 * Active interstate authority confirmed by a record on file. A USDOT or MC number, or an
 * "interstate" label, does not count. Not a quality score.
 */
export function hasInterstateAuthority(company: Company): boolean {
  return hasConfirmedInterstateAuthority(company);
}

/**
 * Listed as interstate, or carries a federal number. This only keeps the company behind
 * "Show all companies on file". It never makes it a confirmed mover.
 */
function isInterstateListingOnFile(company: Company): boolean {
  if (company.serviceScope === 'intrastate') return false;
  if (company.serviceScope === 'interstate') return true;
  return Boolean(company.usdotNumber?.trim() || company.mcNumber?.trim());
}

/**
 * National coverage stated on the record. The directory fills an empty coverage column with
 * "Continental US" and marks it unlisted (coverageListed false); that default is not a claim.
 */
export function isNationalCarrier(company: Company): boolean {
  if (company.coverageListed === false) return false;
  return NATIONAL_COVERAGE.has(String(company.coverage || ''));
}

const MOVER_WORDS =
  /\b(movers?|moving|van\s+lines|relocation|relocators?|hauling|household\s+goods)\b/i;
const NOT_HOUSEHOLD_GOODS =
  /\b(caf[eé]s?|coffee\s+shop|coffeehouse|restaurants?|baker(?:y|ies)|bistros?|pizzerias?|pizza|salons?|boutiques?|galleries|gallery|fine\s+arts|furniture|dentists?|dental|realty|real\s+estate|law\s+firm|attorneys?|self[-\s]?storage|mini[-\s]?storage|investments?)\b/i;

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

/**
 * The fact that puts a company on a shortlist as a household-goods mover.
 * fmcsa_cargo: the FMCSA cargo-carried list names Household Goods.
 * reviewed_safer: a reviewed SAFER snapshot shows household-goods carrier authority.
 * safer_hhg_audit: fmcsa_raw._safer_hhg_audit.category is authorized_hhg_mover
 *   (Dec 23 2026 SAFER HHG audit).
 * active_operating_authority: active interstate authority is on file, but household-goods
 *   authority is not. The interstate default can still list a Carrier or
 *   Carrier/Broker with that flag. It is not household-goods authority. Never used
 *   when a SAFER HHG audit is on file.
 * state_listed_local: an in-state (intrastate) mover record. Same-state routes only.
 * county_assignment: listed for the pickup county. Same-state routes only.
 */
export type HouseholdGoodsEvidence =
  | 'safer_hhg_audit'
  | 'fmcsa_cargo'
  | 'reviewed_safer'
  | 'active_operating_authority'
  | 'state_listed_local'
  | 'county_assignment';

function normalizeUsdot(value: string | null | undefined): string {
  return String(value ?? '').replace(/\D+/g, '').replace(/^0+/, '');
}

/** A reviewed SAFER household-goods carrier snapshot for this business (USDOT and name, 001F). */
function hasReviewedSaferHouseholdGoodsAuthority(company: Company): boolean {
  return Boolean(findReviewedSaferSnapshotForListing(company)?.householdGoodsMotorCarrier);
}

/**
 * In-state mover record: stored as intrastate, or tagged Local Mover. A record
 * that is only missing a USDOT number does not count.
 */
function isStateListedLocalMover(company: Company): boolean {
  if (company.serviceScope === 'intrastate') return true;
  return (company.services ?? []).some((service) => /^local\s*mover$/i.test(String(service).trim()));
}

/** Carrier or carrier/broker. Broker-only records are not the interstate default. */
function isCarrierOrCarrierBroker(company: Company): boolean {
  const entity = String(company.entityType || '').trim();
  if (/carrier\s*\/\s*broker/i.test(entity) || /^carrier$/i.test(entity)) return true;
  const services = (company.services ?? []).map((service) => String(service).trim());
  if (services.some((service) => /carrier\s*\/\s*broker/i.test(service))) return true;
  if (services.some((service) => /^carrier$/i.test(service))) return true;
  return false;
}

/**
 * Interstate default, and the same-state add-on: active USDOT, the stored
 * operating-authority flag, and entity type Carrier or Carrier/Broker.
 * A cargo list that names something other than household goods stays off.
 * A SAFER HHG audit on file decides instead: only authorized_hhg_mover passes.
 * This is not a ranking and not household-goods authority.
 */
export function isDefaultActiveAuthorityCarrier(company: Company): boolean {
  if (company.authorityActive !== true) return false;
  if (!normalizeUsdot(company.usdotNumber)) return false;
  if (isOutOfServiceOrInactive(company)) return false;
  if (!isHouseholdGoodsShortlistEntity(company)) return false;
  // An 'unverified' audit (it names another USDOT) counts as on file, so it is off here too.
  if (hasSaferHhgAudit(company)) return company.saferHhgAuditCategory === 'authorized_hhg_mover';
  if (company.householdGoodsCargoListed === false) return false;
  return isCarrierOrCarrierBroker(company);
}

/** A SAFER HHG audit is on file, 'unverified' included. It decides eligibility in every section. */
function hasSaferHhgAudit(company: Company): boolean {
  return company.saferHhgAuditCategory !== null && company.saferHhgAuditCategory !== undefined;
}

export function isOutOfServiceOrInactive(company: Company): boolean {
  if (company.outOfService === true) return true;
  return company.usdotStatus === 'OUT OF SERVICE' || company.usdotStatus === 'INACTIVE';
}

/**
 * Household-goods mover eligibility for the Move Plan shortlist.
 * 1. Inactive or out-of-service USDOT, or a non-mover business: never listed.
 * 1a. SAFER HHG audit on file (fmcsa_raw._safer_hhg_audit): only
 *     authorized_hhg_mover lists on interstate routes. Every other category is
 *     excluded there. On same-state routes, SAFER out-of-service and confirmed
 *     non-HHG types (general freight, HHG broker, HHG forwarder) are excluded; other
 *     categories, and an 'unverified' audit that names another USDOT, keep county and
 *     in-state records only, never the federal fallback. With no audit on file, steps 2-5 apply.
 * 2. Reviewed SAFER HHG snapshot: listed.
 * 3. A non-empty FMCSA cargo-carried list: listed only when it names Household Goods.
 * 4. No cargo list on file: falls back to active interstate operating authority
 *    (temporary, see active_operating_authority).
 * 5. Same-state routes also keep pickup-county assignments and in-state mover records.
 * Returns null when nothing on file supports household goods.
 */
export function householdGoodsEvidence(
  company: Company,
  options?: { interstate?: boolean; localSlugs?: ReadonlySet<string> }
): HouseholdGoodsEvidence | null {
  if (isOutOfServiceOrInactive(company)) return null;
  if (!isHouseholdGoodsShortlistEntity(company)) return null;

  const federalAuthorityOff = company.authorityActive === false;

  const auditCategory = company.saferHhgAuditCategory;
  if (auditCategory !== null && auditCategory !== undefined) {
    if (auditCategory === 'authorized_hhg_mover' && !federalAuthorityOff) return 'safer_hhg_audit';
    if (options?.interstate) return null;
    // Same-state: a SAFER out-of-service status or a confirmed non-HHG carrier type
    // never lists. Other categories keep county and in-state records only.
    if (company.saferHhgAuditOutOfService === true) return null;
    if ((SAFER_HHG_CONFIRMED_NON_MOVER as readonly string[]).includes(auditCategory)) return null;
    if (options?.localSlugs?.has(company.slug)) return 'county_assignment';
    if (isStateListedLocalMover(company)) return 'state_listed_local';
    return null;
  }

  if (!federalAuthorityOff && hasReviewedSaferHouseholdGoodsAuthority(company)) {
    return 'reviewed_safer';
  }

  // A captured cargo list without Household Goods is a confirmed non-HHG carrier.
  if (company.householdGoodsCargoListed === false) return null;

  if (!federalAuthorityOff && company.householdGoodsCargoListed === true) return 'fmcsa_cargo';

  if (!options?.interstate) {
    if (options?.localSlugs?.has(company.slug)) return 'county_assignment';
    if (isStateListedLocalMover(company)) return 'state_listed_local';
  }

  // Confirmed authority and the operating role: a USDOT and a Carrier or Carrier/Broker
  // role (isDefaultActiveAuthorityCarrier). A broker-only record is not this evidence.
  if (
    !federalAuthorityOff &&
    !isStateListedLocalMover(company) &&
    hasInterstateAuthority(company) &&
    isDefaultActiveAuthorityCarrier(company)
  ) {
    return 'active_operating_authority';
  }
  return null;
}

function normalizeCity(value: string): string {
  return value
    .toLowerCase()
    .replace(/\bst\.\b/g, 'saint')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const STATE_CODE_BY_NAME = new Map(
  localStates.map((state) => [state.name.toLowerCase(), state.code])
);
const STATE_CODES = new Set(localStates.map((state) => state.code));
const STATE_NAMES_LONGEST_FIRST = [...localStates]
  .map((state) => state.name)
  .sort((left, right) => right.length - left.length);

/** A written state abbreviation or full state name. Unknown tokens are not a state. */
function stateCodeFromSegment(segment: string): string | null {
  const withoutCountry = segment
    .trim()
    .replace(/\s*,?\s*(usa|u\.s\.a\.|united states)$/i, '')
    .trim();
  const token = withoutCountry.replace(/\./g, '').replace(/\s+/g, ' ').trim();
  if (!token) return null;
  if (/^[A-Za-z]{2}$/.test(token)) {
    const code = token.toUpperCase();
    return STATE_CODES.has(code) ? code : null;
  }
  return STATE_CODE_BY_NAME.get(token.toLowerCase()) ?? null;
}

function parseTrailingState(text: string): { city: string; stateCode: string } | null {
  const lower = text.toLowerCase();
  for (const name of STATE_NAMES_LONGEST_FIRST) {
    const needle = name.toLowerCase();
    if (!lower.endsWith(needle)) continue;
    const city = text.slice(0, text.length - name.length).replace(/[,\s]+$/, '').trim();
    const code = STATE_CODE_BY_NAME.get(needle);
    if (city && code) return { city, stateCode: code };
  }
  const codeMatch = text.match(/^(.*?)[,\s]+([A-Za-z]{2})\.?$/);
  if (!codeMatch) return null;
  const code = stateCodeFromSegment(codeMatch[2] ?? '');
  const city = (codeMatch[1] ?? '').replace(/[,\s]+$/, '').trim();
  if (!code || !city) return null;
  return { city, stateCode: code };
}

/**
 * Written city and state. Full state names and abbreviations both count.
 * A missing or unknown state is not filled in from the pickup or from a
 * city name that exists in more than one state.
 */
function parseHeadquarters(headquarters: string): { city: string; stateCode: string } | null {
  let text = headquarters.trim().replace(/\s+/g, ' ');
  if (!text) return null;
  text = text.replace(/,?\s+\d{5}(?:-\d{4})?\s*$/, '').trim().replace(/[,\s]+$/, '');
  if (!text) return null;
  const parts = text.split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) {
    for (let index = parts.length - 1; index >= 1; index -= 1) {
      const code = stateCodeFromSegment(parts[index] ?? '');
      if (!code) continue;
      const city = (parts[index - 1] ?? '').trim();
      if (!city || stateCodeFromSegment(city)) continue;
      return { city, stateCode: code };
    }
  }
  return parseTrailingState(text);
}

/**
 * City and state for distance and section placement.
 * The written state wins in every address format. The pickup state is not
 * used when the headquarters leaves the state out.
 */
export function resolveHeadquarters(
  company: Company,
  place: UsZipPlace
): { city: string; stateCode: string } | null {
  void place;
  return parseHeadquarters(company.headquarters || '');
}

let cityPoints: Map<string, { lat: number; lng: number }> | null = null;
let cityCounties: Map<string, string> | null = null;

function marketPoint(city: string, stateCode: string): { lat: number; lng: number } | null {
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

function countyForCity(city: string, stateCode: string): string | null {
  if (!cityCounties) {
    cityCounties = new Map();
    for (const place of getUsPlaceIndex()) {
      if (!place.countyName) continue;
      cityCounties.set(`${place.cityNorm}|${place.stateCode.toUpperCase()}`, place.countyName);
    }
  }
  return cityCounties.get(`${normalizePlaceQuery(city)}|${stateCode.toUpperCase()}`) ?? null;
}

/**
 * city: same city as the pickup, or the headquarters city is a known market point.
 * county: only the centroid of the headquarters county is known. Good enough to
 * order movers, too coarse to show as a distance.
 */
export type PickupDistanceBasis = 'city' | 'county';

export type PickupDistance = { miles: number; basis: PickupDistanceBasis };

/** Distance from the pickup point to the headquarters, with its basis. Null when unknown. */
export function pickupDistance(company: Company, place: UsZipPlace): PickupDistance | null {
  if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng)) return null;
  const parsed = resolveHeadquarters(company, place);
  if (!parsed) return null;
  if (
    place.city?.trim() &&
    normalizeCity(parsed.city) === normalizeCity(place.city) &&
    parsed.stateCode === place.stateCode.toUpperCase()
  ) {
    return { miles: 0, basis: 'city' };
  }
  const market = marketPoint(parsed.city, parsed.stateCode);
  if (market) {
    return { miles: haversineMiles(place, market), basis: place.city?.trim() ? 'city' : 'county' };
  }
  const county = countyForCity(parsed.city, parsed.stateCode);
  const centroid = county ? countyCentroid(parsed.stateCode, county) : null;
  if (centroid) return { miles: haversineMiles(place, centroid), basis: 'county' };
  return null;
}

/** Miles from the pickup place to the company's headquarters. Null when unknown. */
export function pickupDistanceMiles(company: Company, place: UsZipPlace): number | null {
  return pickupDistance(company, place)?.miles ?? null;
}

/**
 * Pickup-state companies stay. Other states stay only when they publish
 * national coverage. Interstate routes also require confirmed interstate
 * authority, so a neighboring intrastate mover, or one with only a USDOT or MC
 * number, is not listed as if it could make the move.
 * Household-goods eligibility is checked separately (householdGoodsEvidence).
 */
export function servesPickupShortlist(
  company: Company,
  place: UsZipPlace,
  interstate: boolean
): boolean {
  if (!isInPickupArea(company, place)) return false;
  return !interstate || hasInterstateAuthority(company);
}

function isInPickupArea(company: Company, place: UsZipPlace): boolean {
  const resolved = resolveHeadquarters(company, place);
  const inPickup = resolved
    ? resolved.stateCode === place.stateCode.toUpperCase()
    : hqInState(company.headquarters || '', place);
  return inPickup || isNationalCarrier(company) || isReviewedNationalVanLine(company);
}

/**
 * Order movers for a shortlist. This is not a ranking and not a score.
 * Only confirmed household-goods movers are listed (householdGoodsEvidence).
 * ZIP and city routes: local, then statewide, then national, and closest to
 * the pickup point first inside each group. Movers whose headquarters has no
 * known point follow the ones that do, in name order.
 * State-only routes use the state center the same way. Name A–Z is opt-in.
 * Ties and unknowns always fall back to name, then id, so the order is stable.
 * Returns up to `limit` unique household-goods movers.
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
    /** proximity when the pickup has coordinates. name for an explicit A–Z list. */
    order?: 'proximity' | 'name';
    /** Include companies that are on file but are not confirmed household-goods movers. */
    includeUnconfirmed?: boolean;
    perTierLimit?: number;
  }
): RankedCompany[] {
  return collectShortlist(companies, place, county, options).confirmed;
}

export type ShortlistPools = {
  confirmed: RankedCompany[];
  /** On file for this pickup, not a confirmed household-goods mover. */
  hidden: RankedCompany[];
};

/**
 * Confirmed household-goods movers, plus everyone else on file for this pickup.
 * Hidden companies are not a ranking. They stay behind "Show all companies on file".
 */
export function collectShortlist(
  companies: Company[],
  place: UsZipPlace,
  county: LocalCounty | null,
  options?: {
    limit?: number;
    localSlugs?: ReadonlySet<string>;
    interstate?: boolean;
    order?: 'proximity' | 'name';
    includeUnconfirmed?: boolean;
    /** Keep this many movers in each coverage tier instead of one global limit. */
    perTierLimit?: number;
  }
): ShortlistPools {
  const localSlugs = options?.localSlugs;
  const interstate = options?.interstate === true;
  const hasPickupPoint =
    Boolean(place.city?.trim() || place.stateCode?.trim()) &&
    Number.isFinite(place.lat) &&
    Number.isFinite(place.lng);
  const byProximity = hasPickupPoint && options?.order !== 'name';

  const confirmed: RankedCompany[] = [];
  const hidden: RankedCompany[] = [];
  for (const c of companies) {
    if (!isInPickupArea(c, place)) continue;
    if (interstate && !isInterstateListingOnFile(c) && !hasInterstateAuthority(c)) continue;
    if (isOutOfServiceOrInactive(c)) continue;
    const evidence = householdGoodsEvidence(c, { interstate, localSlugs });
    // An audit that does not support this route keeps the company out of every section,
    // including "Show all companies on file".
    if (evidence === null && hasSaferHhgAudit(c)) continue;
    const proven =
      evidence === 'safer_hhg_audit' ||
      evidence === 'fmcsa_cargo' ||
      evidence === 'reviewed_safer' ||
      evidence === 'state_listed_local' ||
      evidence === 'county_assignment';
    const confirmedMover =
      servesPickupShortlist(c, place, interstate) &&
      (proven || isDefaultActiveAuthorityCarrier(c));
    const distance = hasPickupPoint ? pickupDistance(c, place) : null;
    const row: RankedCompany = {
      ...c,
      coverageTier: classifyMoverCoverage(c, place, county, localSlugs),
      householdGoodsEvidence:
        evidence ?? (isDefaultActiveAuthorityCarrier(c) ? 'active_operating_authority' : null),
      pickupMiles: distance?.miles ?? null,
      pickupDistanceBasis: distance?.basis ?? null,
    };
    if (confirmedMover) confirmed.push(row);
    else hidden.push(row);
  }

  const sortRows = (rows: RankedCompany[]) => {
    rows.sort((a, b) => {
      const tierDiff = TIER_ORDER[a.coverageTier] - TIER_ORDER[b.coverageTier];
      if (tierDiff !== 0) return tierDiff;
      // National van lines are a list, not a nearest-first ranking.
      if (a.coverageTier === 'national') {
        return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
      }
      if (byProximity) {
        const left = a.pickupMiles;
        const right = b.pickupMiles;
        if (left != null && right != null && Math.abs(left - right) > 0.05) return left - right;
        if (left != null && right == null) return -1;
        if (left == null && right != null) return 1;
      }
      return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    });
  };
  sortRows(confirmed);
  sortRows(hidden);

  const unique = (rows: RankedCompany[], limit: number) => {
    const seen = new Set<string>();
    const out: RankedCompany[] = [];
    for (const c of rows) {
      if (seen.has(c.slug)) continue;
      seen.add(c.slug);
      out.push(c);
      if (out.length >= limit) break;
    }
    return out;
  };

  const listed = options?.includeUnconfirmed ? [...confirmed, ...hidden] : confirmed;
  if (options?.includeUnconfirmed) sortRows(listed);
  const perTier = options?.perTierLimit;
  const takeConfirmed = () => {
    if (!perTier || perTier <= 0) return unique(listed, options?.limit ?? 10);
    const counts: Record<MoverCoverageTier, number> = { local: 0, state: 0, national: 0, outside: 0 };
    const seen = new Set<string>();
    const out: RankedCompany[] = [];
    for (const row of listed) {
      if (seen.has(row.slug)) continue;
      if (counts[row.coverageTier] >= perTier) continue;
      seen.add(row.slug);
      counts[row.coverageTier] += 1;
      out.push(row);
    }
    return out;
  };
  return {
    confirmed: takeConfirmed(),
    hidden: unique(hidden, Number.POSITIVE_INFINITY),
  };
}

/**
 * Whether the company's own record says it serves a state.
 * true: headquarters in that state, a listed county there, or a stated coverage
 * region that includes it. false: the record states coverage that excludes it.
 * null: nothing on file says either way (for example a default coverage value).
 */
export function servesStateOnFile(company: Company, stateCode: string): boolean | null {
  const code = stateCode.trim().toUpperCase();
  const slug = stateCodeToSlug(code);
  if (!slug) return null;

  if (extractStateCodeFromHeadquarters(company.headquarters) === code) return true;
  if ((company.coverageCounties ?? []).some((county) => county?.stateSlug === slug)) return true;

  if (companyResolvesAsLocalMover(company)) return false;
  if (company.coverageListed === false) return null;

  const coverage = String(company.coverage || '');
  if (coverage === 'All 50 States') return (ALL_US_STATE_SLUGS as readonly string[]).includes(slug);
  if (coverage === 'Continental US') {
    return (CONTINENTAL_US_STATE_SLUGS as readonly string[]).includes(slug);
  }
  const regional = REGION_STATE_SLUGS[coverage as keyof typeof REGION_STATE_SLUGS];
  if (regional) return regional.includes(slug);
  return null;
}

/** Years in business on file. Null when the record has neither a count nor a founding year. */
export function yearsOnFile(company: Company, currentYear: number): number | null {
  const stored = Number(company.yearsInBusiness);
  if (Number.isFinite(stored) && stored > 0) return Math.floor(stored);
  const founded = Number(company.foundedYear);
  if (Number.isInteger(founded) && founded >= 1800 && founded <= currentYear) {
    return currentYear - founded;
  }
  return null;
}

/**
 * Verified FMCSA complaints-API count confirmed by the latest lookup.
 * Null when the count is missing, unverified, or the latest check failed.
 * A failed check keeps the previous count for display and stays out of the
 * "No complaints" filter until a later lookup confirms zero.
 */
export function fmcsaComplaintsOnFile(company: Company): number | null {
  const evidence = getComplaintEvidence(company);
  if (evidence.status !== 'recorded' || evidence.latestCheckFailed) return null;
  return evidence.complaints;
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
    case 'outside':
      return `Other companies outside ${place.stateName}`;
  }
}