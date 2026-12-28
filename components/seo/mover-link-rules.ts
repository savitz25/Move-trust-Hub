import {
  householdGoodsEvidence,
  isDefaultActiveAuthorityCarrier,
  resolveHeadquarters,
} from '@/lib/home/rank-movers-for-route';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import { getUsPlaceIndex, normalizePlaceQuery } from '@/lib/geo/us-place-index';
import zipToCounty from '@/data/zip-to-county.json';
import { sanitizeCityLocality } from '@/lib/data-quality/location';
import { stateCodeToSlug } from '@/lib/directory/coverage-filter';
import { zipAfterStateCode } from '@/lib/local-movers/parse-headquarters';
import { applyShopperBrand } from '@/lib/companies/shopper-brand';
import { researchRole } from '@/lib/company/research-profile';
import { assessProfileQuality } from '@/lib/directory/profile-quality';
import { isSeoIndexableCompany } from '@/lib/provider/publication';
import { isSitemapExcludedHoldProfile } from '@/lib/seo/sitemap-hold-profiles';
import type { Company } from '@/types';

/** One crawlable profile link. Kept small: the whole list is cached as one entry. */
export type MoverLink = {
  slug: string;
  name: string;
  role: string;
  city: string | null;
  /** Two-letter state from the recorded headquarters. Null when none is written. */
  state: string | null;
  countySlug: string | null;
};

/** "1. A1 Fargo Van And Storage; 2. American Fargo": several businesses in one record. */
export function isMergedCompanyName(name: string | null | undefined): boolean {
  return /^\s*1[.)]\s.*;\s*2[.)]\s/.test(name ?? '');
}

/**
 * The movers the Move Plan shortlist lists. Same rule as `collectShortlist`:
 * householdGoodsEvidence, and when that is only active operating authority, the record
 * must also be a Carrier or Carrier/Broker. Broker-only records stay off.
 * Stricter in one way: with a SAFER HHG audit on file, only authorized_hhg_mover is listed,
 * so an in-state record does not keep a company the audit did not confirm.
 */
export function isListedMover(company: Company): boolean {
  if (isMergedCompanyName(company.name)) return false;
  const audit = company.saferHhgAuditCategory;
  if (audit && audit !== 'authorized_hhg_mover') return false;
  const evidence = householdGoodsEvidence(company);
  if (evidence === null) return false;
  return evidence !== 'active_operating_authority' || isDefaultActiveAuthorityCarrier(company);
}

/** First screen of /companies and /compare: a listed mover with a USDOT number on file. */
export function isFirstScreenMover(company: Company): boolean {
  return /\d/.test(company.usdotNumber ?? '') && isListedMover(company);
}

/**
 * Group A of the profile index rule: a listed mover with a known role and a dated FMCSA
 * check, whose profile is indexable. Only these profiles get a crawl link.
 */
export function isCrawlLinkedMover(company: Company): boolean {
  if (!isListedMover(company)) return false;
  if (!isSeoIndexableCompany(company) || isSitemapExcludedHoldProfile(company.slug)) return false;
  if (!company.fmcsaLastChecked?.trim() && !company.saferHhgAuditLookedUpAt?.trim()) return false;
  return researchRole(company) !== 'Unknown' && assessProfileQuality(company).indexable;
}

function roleLabel(company: Company): string {
  const entity = String(company.entityType ?? '').trim();
  if (/carrier\s*\/\s*broker/i.test(entity)) return 'Carrier / Broker';
  if (company.serviceScope === 'intrastate') return 'In-state mover';
  if (/^carrier$/i.test(entity)) return 'Carrier';
  return (company.services ?? []).some((s) => /^local\s*mover$/i.test(String(s).trim()))
    ? 'In-state mover'
    : 'Carrier';
}

function displayCity(city: string): string {
  if (city !== city.toUpperCase()) return city;
  return city.toLowerCase().replace(/(^|[\s\-.'])([a-z])/g, (_, gap, letter) => gap + letter.toUpperCase());
}

// resolveHeadquarters reads only the company. It does not use the place it is given.
const NO_PLACE = {} as UsZipPlace;

type RecordedPlace = { city: string | null; stateCode: string; zip: string | null };

/** City, state and ZIP written in one address. A street or suite fragment is not a city. */
function placeIn(company: Company, address: string | null | undefined): RecordedPlace | null {
  const parsed = resolveHeadquarters({ ...company, headquarters: address ?? '' }, NO_PLACE);
  if (!parsed) return null;
  const city = /^\d/.test(parsed.city) ? '' : sanitizeCityLocality(parsed.city).city;
  return { city: city || null, stateCode: parsed.stateCode, zip: zipAfterStateCode(address) };
}

/**
 * The recorded headquarters. The street address fills in a missing city, state or ZIP,
 * and only when it does not disagree with the headquarters. Nothing is guessed.
 */
function recordedPlace(company: Company): RecordedPlace | null {
  const headquarters = placeIn(company, company.headquarters);
  const address = placeIn(company, company.physicalAddress);
  if (!address) return headquarters;
  const same = (left: string, right: string) => normalizePlaceQuery(left) === normalizePlaceQuery(right);
  if (!headquarters) {
    const cityOnly = company.headquarters?.trim();
    return !cityOnly || (address.city && same(cityOnly, address.city)) ? address : null;
  }
  if (headquarters.stateCode !== address.stateCode) return headquarters;
  if (headquarters.city && address.city && !same(headquarters.city, address.city)) return headquarters;
  return {
    city: headquarters.city ?? address.city,
    stateCode: headquarters.stateCode,
    zip: headquarters.zip ?? address.zip,
  };
}

const ZIP_TO_COUNTY = zipToCounty as Record<string, string>;
let countyByCity: Map<string, string> | null = null;

/** ZIP first (Census ZCTA primary county), then an exact city name. No partial matches. */
function countySlugFor({ city, stateCode, zip }: RecordedPlace): string | null {
  const [zipState, zipCounty] = (zip ? ZIP_TO_COUNTY[zip] ?? '' : '').split('/');
  if (zipCounty && zipState === stateCodeToSlug(stateCode)) return zipCounty;
  if (!city) return null;
  if (!countyByCity) {
    countyByCity = new Map();
    for (const place of getUsPlaceIndex()) {
      if (place.countySlug) {
        countyByCity.set(`${place.cityNorm}|${place.stateCode.toUpperCase()}`, place.countySlug);
      }
    }
  }
  return countyByCity.get(`${normalizePlaceQuery(city)}|${stateCode}`) ?? null;
}

function byName(a: MoverLink, b: MoverLink): number {
  return (
    a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true }) ||
    a.slug.localeCompare(b.slug)
  );
}

/** One link per crawl-linked mover, A to Z. */
export function buildMoverLinks(companies: Company[]): MoverLink[] {
  const bySlug = new Map<string, MoverLink>();
  for (const raw of companies) {
    const company = applyShopperBrand(raw);
    const slug = (company.slug ?? '').trim();
    if (!slug || bySlug.has(slug)) continue;
    if (!isCrawlLinkedMover(company)) continue;
    const place = recordedPlace(company);
    bySlug.set(slug, {
      slug,
      name: company.name,
      role: roleLabel(company),
      city: place ? place.city && displayCity(place.city) : company.headquarters?.trim() || null,
      state: place?.stateCode ?? null,
      countySlug: place ? countySlugFor(place) : null,
    });
  }
  return [...bySlug.values()].sort(byName);
}

/** Cities A to Z, and movers A to Z inside each city. */
export function groupMoversByCity(links: MoverLink[]): { city: string; movers: MoverLink[] }[] {
  const groups = new Map<string, { city: string; movers: MoverLink[] }>();
  for (const link of links) {
    const city = link.city ?? 'City not on file';
    const key = normalizePlaceQuery(city);
    const group = groups.get(key) ?? { city, movers: [] };
    group.movers.push(link);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, movers: [...group.movers].sort(byName) }))
    .sort((a, b) => a.city.localeCompare(b.city, 'en', { sensitivity: 'base' }));
}

/**
 * Pages that read URL parameters keep the clean canonical. A URL that carries any
 * parameter is noindex,follow.
 */
export function parameterUrlRobots(
  params: Record<string, string | string[] | undefined>
): { noIndex: boolean } {
  return {
    noIndex: Object.values(params).some((value) =>
      (Array.isArray(value) ? value : [value]).some((item) => Boolean(item?.trim()))
    ),
  };
}
