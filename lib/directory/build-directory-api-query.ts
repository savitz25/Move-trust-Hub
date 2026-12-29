import type {
  DirectoryCoverageFilter,
  DirectoryFilters,
  ServiceType,
  SortOption,
} from '@/types';
import type { DirectoryFilterInput } from '@/lib/directory/filter-companies';
import { DIRECTORY_PAGE_SIZE } from '@/lib/directory/page-size';
import { normalizeCoverageFilter } from '@/lib/directory/coverage-filter';
import { parseDirectoryResearchQuery, queryPlanServices } from '@/lib/directory/parse-directory-research-query';

const SORT_OPTIONS = new Set<SortOption>([
  'relevance',
  'reputation',
  'price-low',
  'price-high',
  'years',
]);

function firstParam(
  value: string | string[] | undefined
): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

/** Parse counties from counties, counties[], or coverageCounties. */
export function parseCountiesParam(
  searchParams: Record<string, string | string[] | undefined>
): string[] {
  const out: string[] = [];

  const push = (raw: string | string[] | undefined) => {
    if (raw == null) return;
    const parts = Array.isArray(raw) ? raw : [raw];
    for (const part of parts) {
      for (const piece of String(part).split(',')) {
        const s = piece.trim().toLowerCase();
        if (s) out.push(s);
      }
    }
  };

  push(searchParams.counties);
  push(searchParams['counties[]']);
  push(searchParams.coverageCounties);

  return [...new Set(out)];
}

function normalizeModeToken(raw: string | undefined): DirectoryCoverageFilter['mode'] | null {
  if (!raw) return null;
  const t = raw.trim().toLowerCase();
  if (t === 'any') return 'any';
  if (t === 'national' || t === 'nationwide') return 'national';
  if (t === 'regional' || t === 'region') return 'regional';
  if (t === 'state' || t === 'county' || t === 'state / county') return 'state';
  return null;
}

function parseCoverageFilterFromParams(
  searchParams: Record<string, string | string[] | undefined>
): DirectoryCoverageFilter {
  const counties = parseCountiesParam(searchParams);
  const state =
    firstParam(searchParams.state) ||
    firstParam(searchParams.coverageState) ||
    null;

  // Accept coverage=state and coverageMode=state (user-facing direct links)
  const modeFromCoverage = normalizeModeToken(firstParam(searchParams.coverage));
  const modeFromMode = normalizeModeToken(firstParam(searchParams.coverageMode));
  const modeRaw = modeFromMode || modeFromCoverage;

  // Prefer explicit state= / counties / coverage=state for direct links
  if (modeRaw === 'state' || state || counties.length > 0) {
    return normalizeCoverageFilter({
      state,
      counties,
      coverageFilter: {
        mode: 'state',
        stateCode: state,
        countySlugs: counties,
      },
    });
  }

  if (modeRaw === 'national' || modeRaw === 'regional' || modeRaw === 'any') {
    return {
      mode: modeRaw,
      region:
        (firstParam(searchParams.coverageRegion) as DirectoryCoverageFilter['region']) ||
        null,
      stateCode: null,
      countySlugs: [],
    };
  }

  return normalizeCoverageFilter({
    coverage: (firstParam(searchParams.coverage) as DirectoryFilters['coverage']) || 'Any',
  });
}

/** Parse directory filters from Next.js `searchParams` (SSR). */
export function directoryFiltersFromSearchParams(
  searchParams: Record<string, string | string[] | undefined>
): DirectoryFilterInput {
  const originalSearch = firstParam(searchParams.search)?.trim() ?? '';
  const queryPlan = parseDirectoryResearchQuery(originalSearch);
  const sortRaw = firstParam(searchParams.sort);
  const hasSearch = Boolean(queryPlan.identityQuery);
  const sort: SortOption =
    sortRaw && SORT_OPTIONS.has(sortRaw as SortOption)
      ? (sortRaw as SortOption)
      : hasSearch || queryPlan.researchMode
        ? 'relevance'
        : 'reputation';

  const servicesRaw = firstParam(searchParams.services);
  const explicitServices = servicesRaw
    ? (servicesRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean) as ServiceType[])
    : [];
  const services = [...new Set([...explicitServices, ...queryPlanServices(queryPlan)])] as ServiceType[];

  const maxPriceRaw = Number(firstParam(searchParams.maxPrice));
  const coverageFilter = parseCoverageFilterFromParams(searchParams);
  const state =
    firstParam(searchParams.state) ||
    firstParam(searchParams.coverageState) ||
    coverageFilter.stateCode ||
    null;
  const counties = parseCountiesParam(searchParams);

  return {
    search: queryPlan.identityQuery,
    sort,
    // Stored Google ratings and BBB grades are not shown, so they do not filter or sort.
    minRating: 0,
    maxPrice: Number.isFinite(maxPriceRaw) && maxPriceRaw > 0 ? maxPriceRaw : 12000,
    coverage:
      (firstParam(searchParams.coverage) as DirectoryFilters['coverage']) || 'Any',
    coverageFilter,
    state,
    counties: counties.length ? counties : coverageFilter.countySlugs,
    onlyFullService:
      firstParam(searchParams.full) === 'true' ||
      firstParam(searchParams.full) === '1',
    // Withheld (001E): the database query cannot check that a stored FMCSA record names the
    // row's own USDOT, so its results and counts would not match the evidence contract.
    // Old ?verified=true links show the unfiltered directory.
    onlyVerified: false,
    services,
    recordedHqState:
      firstParam(searchParams.hqState)?.trim().toUpperCase() ||
      queryPlan.geography?.stateCode ||
      null,
  };
}

function appendCoverageParams(
  params: URLSearchParams,
  filters: Partial<DirectoryFilters> & { state?: string | null; counties?: string[] | null }
) {
  const cf = normalizeCoverageFilter(filters);
  if (cf.mode === 'any') return;

  // Canonical mode token: coverage=state|national|regional
  params.set('coverage', cf.mode);
  params.set('coverageMode', cf.mode);

  if (cf.mode === 'regional' && cf.region) {
    params.set('coverageRegion', cf.region);
    return;
  }
  if (cf.mode === 'national') {
    return;
  }
  if (cf.mode === 'state') {
    if (cf.stateCode) {
      params.set('state', cf.stateCode.toUpperCase());
      params.set('coverageState', cf.stateCode.toUpperCase());
    }
    if (cf.countySlugs?.length) {
      params.set('counties', cf.countySlugs.join(','));
      params.set('coverageCounties', cf.countySlugs.join(','));
    }
  }
}

/** Build query string for GET /api/directory/companies */
export function buildDirectoryApiQuery(options: {
  offset: number;
  limit: number;
  filters: Partial<DirectoryFilters> & { state?: string | null; counties?: string[] | null };
  search: string;
  services: ServiceType[];
}): string {
  const params = new URLSearchParams();
  params.set('offset', String(options.offset));
  params.set('limit', String(options.limit ?? DIRECTORY_PAGE_SIZE));

  const { filters, search, services } = options;
  if (search.trim()) params.set('search', search.trim());
  const plan = parseDirectoryResearchQuery(search);
  if (plan.geography?.stateCode) params.set('hqState', plan.geography.stateCode);
  if (filters.sort && filters.sort !== 'reputation') params.set('sort', filters.sort);
  if (filters.minRating && filters.minRating > 0) {
    params.set('minRating', String(filters.minRating));
  }
  if (filters.maxPrice && filters.maxPrice < 12000) {
    params.set('maxPrice', String(filters.maxPrice));
  }
  appendCoverageParams(params, filters);
  if (filters.onlyFullService) params.set('full', 'true');
  if (filters.onlyVerified) params.set('verified', 'true');
  if (filters.bbbMin) params.set('bbbMin', filters.bbbMin);
  if (services.length > 0) params.set('services', services.join(','));

  return params.toString();
}
