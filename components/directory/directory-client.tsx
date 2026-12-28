'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Company,
  DirectoryCoverageFilter,
  DirectoryFilters,
  SortOption,
  ServiceType,
} from '@/types';
import {
  buildDirectoryApiQuery,
  directoryFiltersFromSearchParams,
} from '@/lib/directory/build-directory-api-query';
import { isDefaultBrowse } from '@/components/directory/directory-browse';
import { loadDirectoryBrowsePage } from '@/components/directory/load-directory-browse-page';
import { normalizeCoverageFilter } from '@/lib/directory/coverage-filter';
import { DIRECTORY_PAGE_SIZE } from '@/lib/directory/page-size';
import type { DirectorySearchScope } from '@/lib/directory/search-scope';
import { useCompareStore } from '@/store/compare-store';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { StarRating } from '@/components/ui/star-rating';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { ChevronDown, Filter, Loader2, X } from 'lucide-react';
import { EditorialReviewVolume } from '@/components/trust/editorial-review-volume';
import { CompanyCard } from '@/components/directory/company-card';
import { IdentityResultCard } from '@/components/search/identity-result-card';
import { CompanyTypeBadges } from '@/components/company/company-type-badges';
import { CompanyVerificationBadges } from '@/components/trust/company-verification-badges';
import { DirectoryCoverageFilterControl } from '@/components/directory/directory-coverage-filter';
import { DirectoryEmptyState } from '@/components/directory/directory-empty-state';
import { PlaceCoverageBanner } from '@/components/directory/place-coverage-banner';
import { resolveDirectoryPlaceQuery } from '@/lib/directory/resolve-place-query';
import { CompanyProfileLink } from '@/components/directory/company-profile-link';
import {
  formatCompanyHeadquarters,
  normalizeCompaniesForDisplay,
} from '@/lib/directory/normalize-company';
import { parseCarrierNumber } from '@/lib/verify-dot/schema';
import { shouldShowComplaintRatio } from '@/lib/data-quality/metrics';
import { getAutoTransportEvidence } from '@/lib/directory/auto-transport-evidence';
import { displayedRatingValue, withheldRatingLabel } from '@/lib/verification/rating-provenance';
import {
  SHOW_SCRAPED_BBB_CONTENT,
  SHOW_STORED_GOOGLE_PLACES_CONTENT,
} from '@/lib/verification/third-party-content';
import { parseDirectoryResearchQuery, queryPlanServices } from '@/lib/directory/parse-directory-research-query';
import { stateCodeToName } from '@/lib/directory/coverage-filter';

const SEARCH_DEBOUNCE_MS = 350;
const URL_SYNC_DEBOUNCE_MS = 450;
const FILTER_FETCH_DEBOUNCE_MS = 280;
const RESULTS_MIN_HEIGHT = 'min-h-[480px] md:min-h-[520px]';

const SERVICE_OPTIONS: ServiceType[] = [
  'Full Service',
  'Carrier',
  'Broker',
  'Carrier / Broker',
  'Local Mover',
  'Container / Portable',
  'Auto Transport',
  'Storage',
];

function serviceFilterLabel(service: ServiceType): string {
  if (service === 'Carrier / Broker') return 'Carrier/Broker';
  return service;
}

function parseCountiesFromSearchParams(searchParams: URLSearchParams): string[] {
  const out: string[] = [];
  const push = (raw: string | null) => {
    if (!raw) return;
    for (const piece of raw.split(',')) {
      const s = piece.trim().toLowerCase();
      if (s) out.push(s);
    }
  };
  push(searchParams.get('counties'));
  push(searchParams.get('counties[]'));
  push(searchParams.get('coverageCounties'));
  for (const value of searchParams.getAll('counties')) push(value);
  for (const value of searchParams.getAll('counties[]')) push(value);
  return [...new Set(out)];
}

/** Map URL coverage / coverageMode → structured mode. */
function modeFromUrl(searchParams: URLSearchParams): DirectoryCoverageFilter['mode'] | null {
  const coverage = (searchParams.get('coverage') || '').trim().toLowerCase();
  const mode = (searchParams.get('coverageMode') || '').trim().toLowerCase();
  const raw = mode || coverage;
  if (raw === 'any') return 'any';
  if (raw === 'national' || raw === 'nationwide') return 'national';
  if (raw === 'regional' || raw === 'region') return 'regional';
  if (raw === 'state' || raw === 'state / county' || raw === 'county') return 'state';
  return null;
}

function coverageFilterFromUrl(searchParams: URLSearchParams): DirectoryCoverageFilter {
  const state =
    searchParams.get('state') || searchParams.get('coverageState') || null;
  const counties = parseCountiesFromSearchParams(searchParams);
  const modeHint = modeFromUrl(searchParams);
  const regionParam =
    searchParams.get('coverageRegion') ||
    (searchParams.get('coverage') &&
    !['any', 'national', 'nationwide', 'regional', 'region', 'state', 'county'].includes(
      (searchParams.get('coverage') || '').toLowerCase()
    )
      ? searchParams.get('coverage')
      : null);

  // Direct links: ?coverage=state&state=AZ&counties=maricopa
  if (modeHint === 'state' || state || counties.length > 0) {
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

  if (modeHint === 'national') {
    return { mode: 'national' };
  }

  if (modeHint === 'regional') {
    return {
      mode: 'regional',
      region: (regionParam as DirectoryCoverageFilter['region']) || 'South',
    };
  }

  if (modeHint === 'any') {
    return { mode: 'any' };
  }

  return normalizeCoverageFilter({
    coverage: searchParams.get('coverage') || 'Any',
    coverageFilter: {
      mode: 'any',
      region: (searchParams.get('coverageRegion') as DirectoryCoverageFilter['region']) || null,
      stateCode: null,
      countySlugs: [],
    },
  });
}
const ALL_SORT_OPTIONS: { value: SortOption; label: string }[] = [
  { value: 'name', label: 'Name (A → Z)' },
  { value: 'relevance', label: 'Identity match' },
  { value: 'rating', label: 'Attributed rating' },
  { value: 'reviews', label: 'Number of Reviews' },
  { value: 'price-low', label: 'Price: Low to High' },
  { value: 'price-high', label: 'Price: High to Low' },
  { value: 'years', label: 'Years in Business' },
  { value: 'complaints', label: 'Lowest Complaint Ratio' },
];

/** Hidden ratings must not order or filter the list either. */
const isRatingSort = (value: string) => value === 'rating' || value === 'reviews';
const SORT_OPTIONS = ALL_SORT_OPTIONS.filter(
  (option) => SHOW_STORED_GOOGLE_PLACES_CONTENT || !isRatingSort(option.value)
);

const BBB_OPTIONS = ['A+', 'A', 'A-', 'B+', 'B', 'B-'];

interface Props {
  /** First page of results (server-side offset 0). */
  initialCompanies: Company[];
  /** Total matches for the SSR query (filtered when URL params present). */
  initialTotal?: number;
  /** Set when the first page is the default browse. Null means there is no next page. */
  initialNextCursor?: number | null;
  pageSize?: number;
  sourcePage?: string;
  scope?: DirectorySearchScope;
}

type DirectoryPageResponse = {
  companies: Company[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
};

export function DirectoryClient({
  initialCompanies,
  initialTotal = initialCompanies.length,
  initialNextCursor,
  pageSize = DIRECTORY_PAGE_SIZE,
  sourcePage = '/companies',
  scope: _scope,
}: Props) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const initialSearch = searchParams.get('search') || '';
  const initialQueryPlan = parseDirectoryResearchQuery(initialSearch);

  const [searchInput, setSearchInput] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch);
  const [isSearchPending, setIsSearchPending] = useState(false);

  const [filters, setFilters] = useState<Partial<DirectoryFilters>>({
    sort: ((): SortOption => {
      const requested = searchParams.get('sort') as SortOption | null;
      if (
        !requested ||
        requested === 'reputation' ||
        (!SHOW_STORED_GOOGLE_PLACES_CONTENT && isRatingSort(requested))
      ) {
        return initialSearch.trim() ? 'relevance' : 'name';
      }
      return requested;
    })(),
    minRating: SHOW_STORED_GOOGLE_PLACES_CONTENT ? Number(searchParams.get('minRating')) || 0 : 0,
    maxPrice: Number(searchParams.get('maxPrice')) || 12000,
    coverage: (searchParams.get('coverage') as DirectoryFilters['coverage']) || 'Any',
    coverageFilter: coverageFilterFromUrl(searchParams),
    onlyFullService: searchParams.get('full') === 'true',
    onlyVerified: searchParams.get('verified') === 'true',
    bbbMin: SHOW_SCRAPED_BBB_CONTENT ? searchParams.get('bbbMin') || undefined : undefined,
  });

  const [showFilters, setShowFilters] = useState(true);
  const [view, setView] = useState<'grid' | 'table'>('grid');
  const [selectedServices, setSelectedServices] = useState<ServiceType[]>(() => {
    const raw = searchParams.get('services');
    const explicit = raw ? raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean) as ServiceType[] : [];
    return [...new Set([...explicit, ...queryPlanServices(initialQueryPlan)])] as ServiceType[];
  });

  const [companies, setCompanies] = useState(() =>
    normalizeCompaniesForDisplay(initialCompanies)
  );
  const [totalMatches, setTotalMatches] = useState(initialTotal);
  const [hasMore, setHasMore] = useState(
    initialNextCursor === undefined ? initialCompanies.length < initialTotal : initialNextCursor !== null
  );
  /** Default browse has no exact total: it lists only movers the shortlist rule accepts. */
  const [browsing, setBrowsing] = useState(initialNextCursor !== undefined);
  const browseCursor = useRef(initialNextCursor ?? 0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingFilter, setLoadingFilter] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchSeq = useRef(0);
  const skipInitialFilterFetch = useRef(true);

  const compareStore = useCompareStore();
  const selectedCount = compareStore.selectedSlugs.length;

  const fetchPage = useCallback(
    async (offset: number, limit: number, append: boolean) => {
      const seq = ++fetchSeq.current;
      const qs = buildDirectoryApiQuery({
        offset,
        limit,
        filters,
        search: debouncedSearch,
        services: selectedServices,
      });

      if (append) setLoadingMore(true);
      else setLoadingFilter(true);
      setLoadError(null);

      try {
        const browse = isDefaultBrowse(
          directoryFiltersFromSearchParams(Object.fromEntries(new URLSearchParams(qs)))
        );
        if (browse) {
          const page = await loadDirectoryBrowsePage({
            cursor: append ? browseCursor.current : 0,
            sort: filters.sort,
          });
          if (seq !== fetchSeq.current) return;
          const next = normalizeCompaniesForDisplay(page.companies);
          setCompanies((prev) => {
            if (!append) return next;
            const shown = new Set(prev.map((company) => company.slug));
            return [...prev, ...next.filter((company) => !shown.has(company.slug))];
          });
          browseCursor.current = page.nextCursor ?? 0;
          setTotalMatches(next.length);
          setHasMore(page.nextCursor !== null);
          setBrowsing(true);
          return;
        }

        const res = await fetch(`/api/directory/companies?${qs}`, {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error('Could not load companies');
        const data = (await res.json()) as DirectoryPageResponse;
        if (seq !== fetchSeq.current) return;

        const next = normalizeCompaniesForDisplay(data.companies ?? []);
        setCompanies((prev) => (append ? [...prev, ...next] : next));
        setTotalMatches(data.total ?? 0);
        setHasMore(Boolean(data.hasMore));
        setBrowsing(false);
      } catch {
        if (seq !== fetchSeq.current) return;
        setLoadError('Could not load more companies. Please try again.');
      } finally {
        if (seq === fetchSeq.current) {
          setLoadingMore(false);
          setLoadingFilter(false);
        }
      }
    },
    [debouncedSearch, filters, selectedServices]
  );

  const parsedCarrierSearch = useMemo(() => {
    const q = debouncedSearch.trim();
    if (!q) return null;
    return parseCarrierNumber(q);
  }, [debouncedSearch]);
  const queryPlan = useMemo(() => parseDirectoryResearchQuery(debouncedSearch), [debouncedSearch]);
  const queryDerivedServices = useRef<ServiceType[]>(queryPlanServices(initialQueryPlan) as ServiceType[]);

  useEffect(() => {
    const nextDerived = queryPlanServices(queryPlan) as ServiceType[];
    setSelectedServices((current) => {
      const withoutPrior = current.filter((service) => !queryDerivedServices.current.includes(service));
      return [...new Set([...withoutPrior, ...nextDerived])] as ServiceType[];
    });
    queryDerivedServices.current = nextDerived;
  }, [queryPlan]);

  const carrierNotInDirectory = useMemo(() => {
    if (!parsedCarrierSearch) return false;
    const norm = (v: string) => v.replace(/\D/g, '');
    return !companies.some((c) =>
      parsedCarrierSearch.type === 'DOT'
        ? norm(c.usdotNumber || '') === parsedCarrierSearch.value
        : norm(c.mcNumber || '') === parsedCarrierSearch.value
    );
  }, [parsedCarrierSearch, companies]);

  useEffect(() => {
    if (searchInput === debouncedSearch) {
      setIsSearchPending(false);
      return;
    }
    setIsSearchPending(true);
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setIsSearchPending(false);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedSearch]);

  // Re-fetch first page when filters/search change (skip mount — SSR seed is enough)
  useEffect(() => {
    if (skipInitialFilterFetch.current) {
      skipInitialFilterFetch.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void fetchPage(0, pageSize, false);
    }, FILTER_FETCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [debouncedSearch, filters, selectedServices, pageSize, fetchPage]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (filters.sort && filters.sort !== 'name' && filters.sort !== 'reputation') {
        params.set('sort', filters.sort);
      }
      if (filters.minRating) params.set('minRating', String(filters.minRating));
      if (filters.maxPrice && filters.maxPrice < 12000) params.set('maxPrice', String(filters.maxPrice));
      if (filters.onlyFullService) params.set('full', 'true');
      if (filters.onlyVerified) params.set('verified', 'true');
      if (filters.bbbMin) params.set('bbbMin', filters.bbbMin);
      if (selectedServices.length) params.set('services', selectedServices.join(','));

      const cf = normalizeCoverageFilter(filters);
      if (cf.mode !== 'any') {
        // Canonical: ?coverage=state&state=AZ&counties=maricopa
        params.set('coverage', cf.mode);
        params.set('coverageMode', cf.mode);
        if (cf.mode === 'national') {
          // keep legacy synonym
        }
        if (cf.mode === 'regional' && cf.region) {
          params.set('coverageRegion', cf.region);
        }
        if (cf.mode === 'state' && cf.stateCode) {
          params.set('state', cf.stateCode.toUpperCase());
          params.set('coverageState', cf.stateCode.toUpperCase());
          if (cf.countySlugs?.length) {
            params.set('counties', cf.countySlugs.join(','));
            params.set('coverageCounties', cf.countySlugs.join(','));
          }
        }
      }

      const nextQuery = params.toString();
      const currentQuery = searchParams.toString();
      if (nextQuery === currentQuery) return;

      // Only sync while the user is still on the directory index.
      // Never replace() after soft-nav to /companies/{slug} has started (would cancel
      // profile navigation and look like “click returns to top of /companies”).
      if (typeof window !== 'undefined' && window.location.pathname !== '/companies') {
        return;
      }

      router.replace(nextQuery ? `/companies?${nextQuery}` : '/companies', { scroll: false });
    }, URL_SYNC_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only push URL when local filter state changes
  }, [debouncedSearch, filters, selectedServices, router]);

  const updateFilter = <K extends keyof DirectoryFilters>(key: K, value: DirectoryFilters[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const setCoverageFilter = (coverageFilter: DirectoryCoverageFilter) => {
    setFilters((prev) => ({
      ...prev,
      coverageFilter,
      // Legacy region field; mode + state live on coverageFilter (and URL coverage=state)
      coverage:
        coverageFilter.mode === 'national'
          ? 'National'
          : coverageFilter.mode === 'regional' && coverageFilter.region
            ? coverageFilter.region
            : 'Any',
    }));
  };

  const toggleService = (svc: ServiceType) => {
    setSelectedServices((prev) =>
      prev.includes(svc) ? prev.filter((s) => s !== svc) : [...prev, svc]
    );
  };

  const clearAllFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setFilters({
      sort: 'name',
      minRating: 0,
      maxPrice: 12000,
      coverage: 'Any',
      coverageFilter: { mode: 'any' },
      onlyFullService: false,
      onlyVerified: false,
      bbbMin: undefined,
    });
    setSelectedServices([]);
  };

  const loadNextPage = () => {
    if (loadingMore || loadingFilter || !hasMore) return;
    // Always append the next batch of pageSize — no total browse cap.
    void fetchPage(companies.length, pageSize, true);
  };

  const showAll = () => {
    if (loadingMore || loadingFilter || !hasMore) return;
    const remaining = Math.max(totalMatches - companies.length, 0);
    if (remaining <= 0) return;
    // Load every remaining match in one request (API allows full directory size).
    void fetchPage(companies.length, remaining, true);
  };

  const coverageFilter = normalizeCoverageFilter(filters);
  const activeFilterCount = [
    debouncedSearch.trim().length > 0,
    filters.minRating && filters.minRating > 0,
    filters.maxPrice && filters.maxPrice < 12000,
    selectedServices.length,
    coverageFilter.mode !== 'any',
    filters.onlyFullService,
    filters.onlyVerified,
    Boolean(filters.bbbMin),
  ].filter(Boolean).length;

  const hasActiveFilters = activeFilterCount > 0;
  const showEmptyState = companies.length === 0 && !loadingFilter;
  const placeMatch = useMemo(
    () => (debouncedSearch.trim() ? resolveDirectoryPlaceQuery(debouncedSearch) : null),
    [debouncedSearch]
  );
  const showingFrom = totalMatches === 0 || companies.length === 0 ? 0 : 1;
  const showingTo = companies.length;
  const isBusy = loadingFilter || isSearchPending;

  return (
    <div>
      <div className="flex flex-col lg:flex-row gap-3 mb-5 items-start lg:items-center justify-between sticky top-[63px] bg-background/95 backdrop-blur z-40 py-3 border-b">
        <div className="flex items-center gap-2 flex-1 w-full lg:w-auto">
          <div className="relative flex-1 max-w-md">
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Company, USDOT, MC, city or state"
              className="h-10 pr-9"
              aria-label="Search companies"
              autoComplete="off"
            />
            {isSearchPending ? (
              <Loader2
                className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground"
                aria-hidden="true"
              />
            ) : null}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowFilters(!showFilters)}
            className="gap-1.5 shrink-0"
            aria-expanded={showFilters}
          >
            <Filter className="h-4 w-4" />
            {showFilters ? 'Hide filters' : 'Filters'}
            {activeFilterCount > 0 ? (
              <Badge variant="secondary" className="ml-1 px-1.5">
                {activeFilterCount}
              </Badge>
            ) : null}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
          <Select
            value={filters.sort}
            onChange={(e) => updateFilter('sort', e.target.value as SortOption)}
            className="min-w-0 flex-1 basis-full sm:basis-auto sm:w-64 lg:w-72 h-10"
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>

          <div className="flex rounded-lg border overflow-hidden shrink-0">
            <Button
              variant={view === 'grid' ? 'default' : 'ghost'}
              size="sm"
              className="rounded-none"
              onClick={() => setView('grid')}
            >
              Grid
            </Button>
            <Button
              variant={view === 'table' ? 'default' : 'ghost'}
              size="sm"
              className="rounded-none"
              onClick={() => setView('table')}
            >
              Table
            </Button>
          </div>

          <Link
            href={
              selectedCount > 0
                ? `/compare?${compareStore.selectedSlugs.map((s) => `add=${encodeURIComponent(s)}`).join('&')}`
                : '/compare'
            }
          >
            <Button variant="outline" size="sm" className="gap-1.5 whitespace-nowrap" disabled={selectedCount === 0}>
              Compare ({selectedCount}/4)
            </Button>
          </Link>
        </div>
      </div>

      {showFilters ? (
        <Card className="mb-6 p-5 space-y-5" data-testid="directory-filters-panel">
          {/* Coverage first — State / County must be obvious and fully expandable */}
          <DirectoryCoverageFilterControl
            value={coverageFilter}
            onChange={setCoverageFilter}
          />

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 pt-1 border-t border-border/60">
            {SHOW_STORED_GOOGLE_PLACES_CONTENT ? (
            <div>
              <div className="text-xs font-medium mb-1.5 text-muted-foreground">MINIMUM RATING</div>
              <div className="flex gap-2 items-center">
                {[3.5, 4, 4.5].map((r) => (
                  <Button
                    key={r}
                    size="sm"
                    variant={filters.minRating === r ? 'default' : 'outline'}
                    onClick={() => updateFilter('minRating', filters.minRating === r ? 0 : r)}
                  >
                    {r}+
                  </Button>
                ))}
              </div>
            </div>
            ) : null}

            <div className="min-w-0">
              <div className="text-xs font-medium mb-1.5 text-muted-foreground">MAX AVG. PRICE</div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={3000}
                  max={12000}
                  step={250}
                  value={filters.maxPrice}
                  onChange={(e) => updateFilter('maxPrice', Number(e.target.value))}
                  className="flex-1 accent-primary min-w-0"
                />
                <div className="text-sm font-medium tabular-nums whitespace-nowrap w-16 text-right">
                  ${(filters.maxPrice || 12000).toLocaleString()}
                </div>
              </div>
            </div>

            {SHOW_SCRAPED_BBB_CONTENT ? (
            <div>
              <div className="text-xs font-medium mb-1.5 text-muted-foreground">MIN BBB RATING</div>
              <div className="flex flex-wrap gap-1.5">
                {BBB_OPTIONS.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => updateFilter('bbbMin', filters.bbbMin === b ? undefined : b)}
                    className={`filter-chip text-xs ${filters.bbbMin === b ? 'filter-chip-active' : ''}`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>
            ) : null}

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!filters.onlyFullService}
                  onChange={(e) => updateFilter('onlyFullService', e.target.checked)}
                />
                Full-Service movers only
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!filters.onlyVerified}
                  onChange={(e) => updateFilter('onlyVerified', e.target.checked)}
                />
                Show only verified listings
              </label>
            </div>
          </div>

          <div>
            <div className="text-xs font-medium mb-2 text-muted-foreground">SERVICES OFFERED</div>
            <div className="flex flex-wrap gap-2">
              {SERVICE_OPTIONS.map((svc) => (
                <button
                  key={svc}
                  type="button"
                  onClick={() => toggleService(svc)}
                  className={`filter-chip ${selectedServices.includes(svc) ? 'filter-chip-active' : ''}`}
                >
                  {serviceFilterLabel(svc)}
                </button>
              ))}
            </div>
          </div>

          {activeFilterCount > 0 ? (
            <div className="text-right">
              <Button variant="ghost" size="sm" onClick={clearAllFilters} className="gap-1 text-xs">
                <X className="h-3.5 w-3.5" /> Clear all filters
              </Button>
            </div>
          ) : null}
        </Card>
      ) : null}

      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 mb-3 text-sm min-h-[1.25rem]">
        <div aria-live="polite" aria-atomic="true" className="text-muted-foreground">
          {isBusy ? (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              Updating results…
            </span>
          ) : totalMatches === 0 ? (
            <span>
              {queryPlan.researchMode && queryPlan.geography
                ? `No published Auto Transport identities in the current cohort match ${queryPlan.role ? `the ${queryPlan.role} role and ` : ''}recorded ${queryPlan.geography.stateName} headquarters filters.`
                : placeMatch
                ? `No interstate name match — see local movers in ${placeMatch.placeLabel}`
                : 'No companies match your criteria'}
            </span>
          ) : browsing ? (
            <span>
              Showing{' '}
              <span className="font-medium text-foreground tabular-nums">{companies.length}</span>{' '}
              movers with active carrier authority on file. Search to find any other company.
            </span>
          ) : (
            <>
              Showing{' '}
              <span className="font-medium text-foreground tabular-nums">
                {showingFrom}–{showingTo}
              </span>{' '}
              of{' '}
              <span className="font-medium text-foreground tabular-nums">{totalMatches}</span>{' '}
              {totalMatches === 1 ? 'company' : 'companies'}
            </>
          )}
        </div>
        <div className="text-muted-foreground hidden sm:block">
          Click row or card to view full profile
        </div>
      </div>

      {selectedServices.includes('Auto Transport') ? (
        <p className="mb-4 rounded-lg border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
          Auto transport results have an FMCSA Company Census cargo record for motor vehicles or
          driveaway/towaway. This source evidence is not a recommendation, service-territory claim,
          or guarantee of current availability; carrier and broker roles remain distinct.
        </p>
      ) : null}

      {queryPlan.researchMode ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm">
          <Badge variant="secondary">Research cohort</Badge>
          <Badge variant="outline">Auto Transport evidence</Badge>
          {queryPlan.role ? <Badge variant="outline">Role: {queryPlan.role}</Badge> : null}
          {queryPlan.geography ? (
            <Badge variant="outline">Recorded HQ: {stateCodeToName(queryPlan.geography.stateCode)}</Badge>
          ) : null}
          {queryPlan.locationIntent === 'SERVICE_TERRITORY' || queryPlan.locationIntent === 'ROUTE_OR_AVAILABILITY' ? (
            <span className="basis-full text-muted-foreground">
              Service territory and route availability are not established by recorded headquarters. View these identities as research options only.
            </span>
          ) : queryPlan.geography ? (
            <span className="basis-full text-muted-foreground">
              Recorded headquarters is not service territory or availability.
            </span>
          ) : null}
        </div>
      ) : null}

      {placeMatch && !showEmptyState ? <PlaceCoverageBanner place={placeMatch} compact /> : null}

      <div className={`relative ${RESULTS_MIN_HEIGHT}`} aria-busy={isBusy}>
        {loadingFilter && companies.length === 0 ? (
          <div
            className="h-[480px] rounded-xl border bg-muted/30 animate-pulse"
            aria-hidden
          />
        ) : showEmptyState ? (
          <DirectoryEmptyState
            searchTerm={debouncedSearch}
            hasActiveFilters={hasActiveFilters}
            parsedCarrier={parsedCarrierSearch}
            carrierNotInDirectory={carrierNotInDirectory}
            sourcePage={sourcePage}
            onClearFilters={clearAllFilters}
            placeMatch={placeMatch}
          />
        ) : view === 'grid' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {companies.map((company) =>
              debouncedSearch.trim() ? (
                <IdentityResultCard
                  key={company.id || company.slug}
                  company={company}
                  query={debouncedSearch}
                  href={`/companies/${company.slug}`}
                />
              ) : (
                <CompanyCard
                  key={company.id || company.slug}
                  company={company}
                  compareStore={compareStore}
                  profileReturnPath={sourcePage}
                />
              )
            )}
          </div>
        ) : (
          <div className="overflow-x-auto border rounded-xl">
            <table className="w-full text-sm data-table">
              <thead>
                <tr>
                  <th className="text-left pl-5">Company</th>
                  {SHOW_STORED_GOOGLE_PLACES_CONTENT ? (
                    <>
                      <th>Rating</th>
                      <th>Industry volume</th>
                    </>
                  ) : null}
                  <th>Avg Price</th>
                  <th>Years</th>
                  <th>Complaints /1k</th>
                  <th className="text-right pr-4">Actions</th>
                </tr>
              </thead>
              <tbody>
                {companies.map((c) => {
                  const showComplaints =
                    c.fmcsaComplaintsRecorded === true &&
                    shouldShowComplaintRatio({
                      complaints: Number(c.fmcsaComplaints) || 0,
                      shipments: Number(c.fmcsaShipments) || 0,
                    });
                  const shipments = Math.max(Number(c.fmcsaShipments) || 0, 1);
                  const ratio = showComplaints
                    ? (
                        ((Number(c.fmcsaComplaints) || 0) / shipments) *
                        1000
                      ).toFixed(1)
                    : null;
                  const showRating = displayedRatingValue(c) != null && (Number(c.reviewCount) || 0) > 0;
                  const selected = compareStore.isSelected(c.slug);
                  return (
                    <tr key={c.id || c.slug} className="hover:bg-muted/40 border-b last:border-0">
                      <td className="pl-5 py-3 font-medium">
                        <CompanyProfileLink
                          slug={c.slug}
                          returnPath={sourcePage}
                          className="hover:underline"
                        >
                          {c.name || 'Unnamed company'}
                        </CompanyProfileLink>
                        <div className="text-xs text-muted-foreground">
                          {formatCompanyHeadquarters(c.headquarters)}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1">
                          <CompanyTypeBadges company={c} size="compact" />
                          <CompanyVerificationBadges
                            company={c}
                            size="compact"
                            className="justify-start"
                          />
                          {getAutoTransportEvidence(c.usdotNumber) ? (
                            <Badge
                              variant="outline"
                              className="text-xs"
                              title="Self-reported MCS-150 cargo classification from the FMCSA Company Census File. Not a recommendation or service-territory guarantee."
                            >
                              FMCSA motor-vehicle cargo evidence
                            </Badge>
                          ) : null}
                        </div>
                      </td>
                      {SHOW_STORED_GOOGLE_PLACES_CONTENT ? (
                      <>
                      <td>
                        {c.ratingProvenance?.withheldReason ? (
                          <span className="text-xs text-muted-foreground">
                            {withheldRatingLabel(c.ratingProvenance)}
                          </span>
                        ) : showRating ? (
                          <div>
                            <StarRating rating={displayedRatingValue(c) ?? 0} size="sm" showNumber />
                            {c.ratingProvenance ? (
                              <div className="text-[11px] text-muted-foreground mt-1">
                                {c.ratingProvenance.sourceLabel} · {c.ratingProvenance.scopeLabel}
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="text-center tabular-nums text-xs">
                        {showRating ? (
                          <EditorialReviewVolume count={Number(c.reviewCount) || 0} />
                        ) : (
                          '—'
                        )}
                      </td>
                      </>
                      ) : null}
                      <td className="text-center tabular-nums">
                        —
                      </td>
                      <td className="text-center">
                        —
                      </td>
                      <td className="text-center text-xs">{ratio ?? '—'}</td>
                      <td className="text-right pr-4">
                        <div
                          className="flex justify-end gap-2"
                          data-card-actions
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button asChild size="sm" variant="outline">
                            <CompanyProfileLink slug={c.slug} returnPath={sourcePage}>
                              Profile
                            </CompanyProfileLink>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant={selected ? 'default' : 'outline'}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              compareStore.toggleCompany(c);
                            }}
                            disabled={!selected && !compareStore.canAddMore()}
                          >
                            {selected ? 'Remove' : 'Compare'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {loadError ? (
          <p className="mt-4 text-center text-sm text-destructive" role="alert">
            {loadError}
          </p>
        ) : null}

        {!showEmptyState && hasMore ? (
          <div className="mt-10 flex flex-col items-center gap-3 border-t pt-8">
            <Button
              type="button"
              size="lg"
              className="h-12 min-w-[min(100%,20rem)] px-8 text-base font-semibold shadow-sm"
              disabled={loadingMore || loadingFilter}
              onClick={loadNextPage}
            >
              {loadingMore ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Loading…
                </>
              ) : (
                <>
                  Show the next {pageSize} companies
                  <ChevronDown className="ml-2 h-4 w-4" aria-hidden />
                </>
              )}
            </Button>
            {browsing ? null : (
              <button
                type="button"
                className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50"
                disabled={loadingMore || loadingFilter}
                onClick={showAll}
              >
                Show all remaining ({Math.max(totalMatches - companies.length, 0)})
              </button>
            )}
          </div>
        ) : null}

        {!showEmptyState && !hasMore && totalMatches > pageSize ? (
          <p className="mt-8 text-center text-sm text-muted-foreground">
            You&apos;ve reached the end of the directory
            {hasActiveFilters ? ' for these filters' : ''}.
          </p>
        ) : null}
      </div>
    </div>
  );
}
