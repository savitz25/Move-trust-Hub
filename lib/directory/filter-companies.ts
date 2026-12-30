import {
  companyGeoPriorityScore,
  companyIsLocal,
  companyMatchesCoverageFilter,
  normalizeCoverageFilter,
  shouldPrioritizeLocalMoversInCoverage,
  extractStateCodeFromHeadquarters,
  extractCityFromHeadquarters,
  recordedCitiesMatch,
  type CoverageMatchOptions,
} from '@/lib/directory/coverage-filter';
import { applyScopeToCompanies, type DirectorySearchScope } from '@/lib/directory/search-scope';
import { scoreCompanySearch } from '@/lib/directory/search-scoring';
import { compareIdentityCompanies, matchCompanyIdentity } from '@/lib/search/match';
import { companyMatchesServiceFilter } from '@/lib/directory/service-filter';
import { canShowVerifiedBadge } from '@/lib/trust/company-display-policy';
import { isIdentityHeldCompany } from '@/lib/verification/identity-hold';
import type { Company, DirectoryFilters, ServiceType } from '@/types';

export type DirectoryFilterInput = Partial<DirectoryFilters> & {
  scope?: DirectorySearchScope;
  /** URL shorthand: state=AZ */
  state?: string | null;
  /** URL shorthand: counties / counties[] */
  counties?: string[] | null;
  /** Exact recorded headquarters/address state. Never service territory. */
  recordedHqState?: string | null;
  /** Exact recorded headquarters/address city. Never service territory. */
  recordedHqCity?: string | null;
};

function hasObservedPrice(company: Company): boolean {
  return (company.avgPricePerMove ?? 0) > 0;
}

/**
 * Sort that actually runs. There is no complaint-ratio order: no source reports shipment
 * volume, and an unknown complaint count is stored as 0. Old links that ask for it, or for
 * the retired score, get name order.
 */
export function effectiveDirectorySort(sort: DirectoryFilters['sort'] | undefined) {
  return !sort || sort === 'reputation' || sort === 'complaints' ? 'name' : sort;
}

function compareObserved(
  aHas: boolean,
  bHas: boolean,
  whenBoth: () => number
): number {
  if (aHas !== bHas) return aHas ? -1 : 1;
  if (!aHas) return 0;
  return whenBoth();
}

function compareByNameThenId(a: Company, b: Company): number {
  return a.name.localeCompare(b.name) || String(a.id).localeCompare(String(b.id));
}

function compareBySort(
  a: Company,
  b: Company,
  sort: DirectoryFilters['sort'] | undefined
): number {
  const mode = effectiveDirectorySort(sort);
  switch (mode) {
    case 'relevance':
      return compareByNameThenId(a, b);
    case 'name':
      return compareByNameThenId(a, b);
    case 'rating':
      return b.overallRating - a.overallRating || compareByNameThenId(a, b);
    case 'reviews':
      return (b.reviewCount ?? 0) - (a.reviewCount ?? 0) || compareByNameThenId(a, b);
    case 'price-low':
      return (
        compareObserved(hasObservedPrice(a), hasObservedPrice(b), () => {
          return a.avgPricePerMove - b.avgPricePerMove;
        }) || compareByNameThenId(a, b)
      );
    case 'price-high':
      return (
        compareObserved(hasObservedPrice(a), hasObservedPrice(b), () => {
          return b.avgPricePerMove - a.avgPricePerMove;
        }) || compareByNameThenId(a, b)
      );
    case 'years':
      return b.yearsInBusiness - a.yearsInBusiness || compareByNameThenId(a, b);
    default:
      return compareByNameThenId(a, b);
  }
}

/** Pure client-safe filter/sort — no Supabase or seed imports. */
export function filterCompanies(
  companies: Company[],
  filters: DirectoryFilterInput,
  coverageOptions?: CoverageMatchOptions
): Company[] {
  let result = applyScopeToCompanies(
    companies.filter((company) => !isIdentityHeldCompany(company)),
    filters.scope
  );
  const searchQuery = filters.search?.trim() ?? '';

  const searchScores = new Map<string, number>();
  if (searchQuery.length > 0) {
    result = result
      .map((company) => {
        const score = scoreCompanySearch(company, searchQuery, filters.scope);
        searchScores.set(company.id || company.slug, score);
        return { company, score };
      })
      .filter((row) => row.score > 0)
      .map((row) => row.company);
  }

  if (filters.minRating && filters.minRating > 0) {
    result = result.filter((c) => c.overallRating >= filters.minRating!);
  }

  if (filters.maxPrice && filters.maxPrice < 12000) {
    result = result.filter(
      (c) => hasObservedPrice(c) && c.avgPricePerMove <= filters.maxPrice!
    );
  }

  if (filters.services && filters.services.length > 0) {
    const services = filters.services;
    const hasAuto = services.includes('Auto Transport');
    const roleServices = new Set<ServiceType>(['Carrier', 'Broker', 'Carrier / Broker']);
    const roles = services.filter((svc) => roleServices.has(svc));
    result = result.filter((c) => {
      if (hasAuto && !companyMatchesServiceFilter(c, 'Auto Transport')) return false;
      if (roles.length && !roles.some((role) => companyMatchesServiceFilter(c, role))) return false;
      const remaining = services.filter((svc) => svc !== 'Auto Transport' && !roleServices.has(svc));
      return remaining.length === 0 || remaining.some((svc) => companyMatchesServiceFilter(c, svc));
    });
  }

  if (filters.recordedHqState) {
    const state = filters.recordedHqState.trim().toUpperCase();
    result = result.filter((company) => extractStateCodeFromHeadquarters(company.headquarters) === state);
  }

  if (filters.recordedHqCity) {
    const city = filters.recordedHqCity;
    result = result.filter((company) =>
      recordedCitiesMatch(city, extractCityFromHeadquarters(company.headquarters))
    );
  }

  const coverageFilter = normalizeCoverageFilter({
    coverage: filters.coverage,
    coverageFilter: filters.coverageFilter,
    state: filters.state,
    counties: filters.counties,
  });

  if (coverageFilter.mode !== 'any') {
    result = result.filter((c) => companyMatchesCoverageFilter(c, coverageFilter, coverageOptions));
  }

  // Default /companies browse stays interstate-focused unless the user:
  // - selects Local Mover service filter,
  // - filters by state/county coverage, or
  // - enters a search term (name/slug/DOT) — local/intrastate companies must be findable.
  const hasActiveSearch = searchQuery.length > 0;
  const wantsLocalMovers =
    Boolean(filters.services?.includes('Local Mover')) ||
    coverageFilter.mode === 'state' ||
    hasActiveSearch;
  if (!wantsLocalMovers) {
    result = result.filter((c) => !companyIsLocal(c));
  }

  if (filters.bbbMin) {
    const order = ['C', 'B-', 'B', 'B+', 'A-', 'A', 'A+'];
    const minIdx = order.indexOf(filters.bbbMin);
    result = result.filter((c) => {
      const idx = order.indexOf(c.bbbRating);
      return idx >= minIdx;
    });
  }

  if (filters.onlyFullService) {
    result = result.filter((c) => {
      const services = Array.isArray(c.services) ? c.services : [];
      return services.includes('Full Service');
    });
  }

  if (filters.onlyVerified) {
    result = result.filter((c) => canShowVerifiedBadge(c));
  }

  if (filters.specialties && filters.specialties.length) {
    result = result.filter((c) => {
      const specialties = Array.isArray(c.specialties) ? c.specialties : [];
      return filters.specialties!.some((sp) =>
        specialties.some((cs) => String(cs).toLowerCase().includes(sp.toLowerCase()))
      );
    });
  }

  const prioritizeLocals = shouldPrioritizeLocalMoversInCoverage(
    filters.services,
    coverageFilter
  );

  result.sort((a, b) => {
    const geoA = companyGeoPriorityScore(a, coverageFilter, {
      ...coverageOptions,
      prioritizeLocalMovers: prioritizeLocals,
    });
    const geoB = companyGeoPriorityScore(b, coverageFilter, {
      ...coverageOptions,
      prioritizeLocalMovers: prioritizeLocals,
    });
    if (geoB !== geoA) return geoB - geoA;

    if (searchQuery.length > 0) {
      const sa = searchScores.get(a.id || a.slug) ?? 0;
      const sb = searchScores.get(b.id || b.slug) ?? 0;
      if (sb !== sa) return sb - sa;
      const ma = matchCompanyIdentity(a, searchQuery);
      const mb = matchCompanyIdentity(b, searchQuery);
      if (ma && mb) return compareIdentityCompanies(a, b, ma, mb);
      const explicitQuality =
        filters.sort && filters.sort !== 'relevance' && filters.sort !== 'reputation';
      if (explicitQuality) return compareBySort(a, b, filters.sort);
      return String(a.id).localeCompare(String(b.id));
    }

    return compareBySort(a, b, filters.sort);
  });

  return result;
}
