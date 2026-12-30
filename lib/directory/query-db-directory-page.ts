import { captureStatementTimeout } from '@/lib/observability/pg-timeout-capture';
import 'server-only';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import {
  normalizeCoverageFilter,
  stateCodeToSlug,
  companyMatchesCoverageFilter,
  extractStateCodeFromHeadquarters,
  extractCityFromHeadquarters,
  recordedCitiesMatch,
} from '@/lib/directory/coverage-filter';
import { prepareCompaniesForDirectoryClient } from '@/lib/directory/directory-client-payload';
import { resolvedHeadquartersCountySlugs } from '@/lib/directory/headquarters-county-resolver';
import type { DirectoryFilterInput } from '@/lib/directory/filter-companies';
import { effectiveDirectorySort, filterCompanies } from '@/lib/directory/filter-companies';
import { canShowVerifiedBadge } from '@/lib/trust/company-display-policy';
import {
  DIRECTORY_MAX_PAGE_LIMIT,
  DIRECTORY_PAGE_SIZE,
} from '@/lib/directory/page-size';
import { scoreCompanySearch } from '@/lib/directory/search-scoring';
import { companyMatchesServiceFilter } from '@/lib/directory/service-filter';
import { AUTO_TRANSPORT_EVIDENCE_USDOTS } from '@/lib/directory/auto-transport-evidence';
import { classifySearchQuery } from '@/lib/search/classify-intent';
import { compareIdentityCompanies, matchCompanyIdentity } from '@/lib/search/match';
import { loadIdentityCandidates } from '@/lib/search/query';
import { SEARCH_ALL_CANDIDATE_LIMIT } from '@/lib/search/types';
import { logger } from '@/lib/logging/logger';
import { getSupabaseAnonKey, getSupabaseUrl, isSupabaseConfigured } from '@/lib/supabase/config';
import {
  hydrateListingPage,
  isPlainReputationListing,
  PLAIN_REPUTATION_LISTING_SQL,
  readPlainListingPage,
} from '@/lib/directory/listing-rank';
import {
  attributeDirectoryPageCompanies,
  companyListProjectionCandidates,
  mapCompanyRow,
} from '@/lib/supabase/queries/companies';
import type { Company, ServiceType } from '@/types';
import type { Database } from '@/types/supabase';
import {
  IDENTITY_HOLD_USDOT_MATCH,
  isDirectoryListedCompany,
} from '@/lib/verification/identity-hold';
import {
  DIRECTORY_BROKER_ENTITY_TYPES,
  DIRECTORY_CARRIER_ENTITY_TYPES,
  DIRECTORY_DUAL_ENTITY_TYPES,
} from '@/lib/intelligence/home-classify';

export type DbDirectoryPageResult = {
  companies: Company[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
};

/** Instrumentation attached for benchmarks / parity harness (not part of public API). */
export type DbDirectoryQueryDiagnostics = {
  engine: 'db';
  path: 'rpc' | 'pg' | 'postgrest' | 'hybrid-local' | 'search-rerank' | 'source-auto';
  dbMs: number;
  mapMs: number;
  rowsFetched: number;
  total: number;
  materializedIntoNode: number;
};

let lastDiagnostics: DbDirectoryQueryDiagnostics | null = null;

const DIRECTORY_PUBLICATION_OR =
  'publication_state.is.null,publication_state.in.(PUBLISHABLE,INDEXABLE,VERIFIED)';
const HELD_USDOT_OR = `usdot_number.is.null,usdot_number.eq.,usdot_number.not.match."${IDENTITY_HOLD_USDOT_MATCH}"`;

export function getLastDbDirectoryDiagnostics(): DbDirectoryQueryDiagnostics | null {
  return lastDiagnostics;
}

function createAnonClient() {
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();
  if (!url || !anonKey) return null;
  return createSupabaseClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const ROLE_SERVICES = new Set<ServiceType>([
  'Carrier',
  'Broker',
  'Carrier / Broker',
  'Local Mover',
]);

function pickRoleFilter(services: ServiceType[] | undefined): string | null {
  if (!services?.length) return null;
  const role = services.find((s) => ROLE_SERVICES.has(s));
  return role ?? null;
}

function recordedHqRoleTypes(services: ServiceType[] | undefined): string[] | null {
  const role = pickRoleFilter(services);
  if (role === 'Carrier') return [...DIRECTORY_CARRIER_ENTITY_TYPES, ...DIRECTORY_DUAL_ENTITY_TYPES];
  if (role === 'Broker') return [...DIRECTORY_BROKER_ENTITY_TYPES, ...DIRECTORY_DUAL_ENTITY_TYPES];
  if (role === 'Carrier / Broker') return [...DIRECTORY_DUAL_ENTITY_TYPES];
  return null;
}

const NOT_OUT_OF_SERVICE = 'out_of_service.is.null,out_of_service.eq.false';

/** State-register imports set the authority flag with no FMCSA check (storedAuthorityActive). */
const FMCSA_CHECK_ON_FILE = 'fmcsa_last_checked.not.is.null,fmcsa_raw.not.is.null';

/**
 * The stored authority flag can outlive the FMCSA record behind it. These match the record facts
 * deriveUsdotStatus reads as inactive or out of service, so the query leaves those rows out
 * instead of the page dropping them after it is counted.
 */
const VERIFIED_CONDITIONS = [
  NOT_OUT_OF_SERVICE,
  FMCSA_CHECK_ON_FILE,
  'fmcsa_raw->>statusCode.is.null,fmcsa_raw->>statusCode.not.in.(I,INACTIVE)',
  'fmcsa_raw->>allowedToOperate.is.null,fmcsa_raw->>allowedToOperate.neq.N',
  'fmcsa_raw->>outOfService.is.null,fmcsa_raw->>outOfService.neq.Y',
  'fmcsa_raw->>oosDate.is.null,fmcsa_raw->>oosDate.eq.""',
];

/** One role per chip, as in directory_query_page: Carrier leaves out Carrier + Broker. */
function exactRoleTypes(role: string): string[] {
  if (role === 'Carrier') return [...DIRECTORY_CARRIER_ENTITY_TYPES];
  if (role === 'Broker') return [...DIRECTORY_BROKER_ENTITY_TYPES];
  return [...DIRECTORY_DUAL_ENTITY_TYPES];
}

/** REST form of directory_query_page's p_state test. */
export function stateCoverageOr(state: string | null | undefined): string | null {
  const code = state?.trim().toUpperCase() ?? '';
  if (!/^[A-Z]{2}$/.test(code)) return null;
  const slug = stateCodeToSlug(code);
  return [
    'coverage.is.null',
    'coverage.eq.""',
    ...['national', 'nationwide', 'continental', 'all 50', 'united states', code].map(
      (text) => `coverage.ilike."*${text}*"`
    ),
    `headquarters.ilike."* ${code}*"`,
    ...(slug ? [`coverage_counties.cs."[{\\"stateSlug\\":\\"${slug}\\"}]"`] : []),
  ].join(',');
}

function nonRoleServices(services: ServiceType[] | undefined): ServiceType[] {
  if (!services?.length) return [];
  return services.filter((s) => !ROLE_SERVICES.has(s));
}

function chunkValues<T>(values: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

async function fetchSourceBackedAutoTransportCompanies(): Promise<Company[]> {
  const supabase = createAnonClient();
  if (!supabase) return [];

  const projections = companyListProjectionCandidates(false);
  for (const columns of projections) {
    const rows: Record<string, unknown>[] = [];
    let projectionUnavailable = false;

    for (const usdots of chunkValues(AUTO_TRANSPORT_EVIDENCE_USDOTS, 75)) {
      const { data, error } = await supabase
        .from('companies')
        .select(columns)
        .in('usdot_number', usdots);
      if (error) {
        captureStatementTimeout(error, 'companies');
        if (error.code === '42703' || error.code === 'PGRST204' || /column/i.test(error.message)) {
          projectionUnavailable = true;
          break;
        }
        logger.warn('directory.auto_transport.fetch_failed', {
          code: error.code,
          message: error.message,
        });
        return [];
      }
      rows.push(...((data ?? []) as unknown as Record<string, unknown>[]));
    }

    if (projectionUnavailable) continue;

    const unique = new Map<string, Company>();
    for (const row of rows) {
      try {
        const company = mapCompanyRow(row);
        if (!isDirectoryListedCompany(company)) continue;
        if (company.serviceScope === 'intrastate') continue;
        if (!companyMatchesServiceFilter(company, 'Auto Transport')) continue;
        unique.set(company.id, company);
      } catch (error) {
        logger.warn('directory.auto_transport.map_failed', {
          id: row.id,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return attributeDirectoryPageCompanies([...unique.values()]);
  }

  return [];
}

function wantsLocalOrCounty(filters: DirectoryFilterInput): boolean {
  const coverage = normalizeCoverageFilter({
    coverage: filters.coverage,
    coverageFilter: filters.coverageFilter,
    state: filters.state,
    counties: filters.counties,
  });
  return (
    Boolean(filters.services?.includes('Local Mover')) ||
    coverage.mode === 'state' ||
    (filters.search?.trim().length ?? 0) > 0
  );
}

function needsHybridCoverage(filters: DirectoryFilterInput): boolean {
  const coverage = normalizeCoverageFilter({
    coverage: filters.coverage,
    coverageFilter: filters.coverageFilter,
    state: filters.state,
    counties: filters.counties,
  });
  // County filters need assignment/static evidence — keep bounded hybrid.
  // Plain state filters use SQL p_state pagination (national + HQ + counties JSON).
  return (
    coverage.mode === 'state' &&
    Boolean(coverage.stateCode) &&
    (coverage.countySlugs?.length ?? 0) > 0
  );
}

async function fetchCompaniesByIds(
  ids: string[]
): Promise<Company[]> {
  if (!ids.length) return [];
  const supabase = createAnonClient();
  if (!supabase) return [];

  // The page is already bounded. Include legacy JSON here so a Google or BBB
  // snapshot that exists only in those columns still reaches the card.
  // The ranking query does not select them.
  const projections = companyListProjectionCandidates(true);
  let rows: Record<string, unknown>[] | null = null;

  for (const columns of projections) {
    const { data, error } = await supabase
      .from('companies')
      .select(columns)
      .in('id', ids);
    if (error) {
      captureStatementTimeout(error, 'companies');
      if (
        error.code === '42703' ||
        error.code === 'PGRST204' ||
        /column/i.test(error.message)
      ) {
        continue;
      }
      logger.warn('directory.db_engine.fetch_by_ids_failed', {
        message: error.message,
        code: error.code,
      });
      return [];
    }
    rows = (data ?? []) as unknown as Record<string, unknown>[];
    break;
  }

  if (!rows?.length) return [];

  const byId = new Map<string, Company>();
  for (const row of rows) {
    try {
      const company = mapCompanyRow(row);
      byId.set(company.id, company);
    } catch (err) {
      logger.warn('directory.db_engine.map_failed', {
        id: row.id,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return attributeDirectoryPageCompanies(hydrateListingPage(ids, [...byId.values()]));
}

const COUNTY_CANDIDATE_PAGE_ROWS = 1000;
const COUNTY_CANDIDATE_MAX_ROWS = 12000;
const COUNTY_ID_FETCH_CHUNK = 150;

type CountyCandidateRow = {
  id: string;
  headquarters: string | null;
  coverage_counties: unknown;
};

/**
 * REST filter for a county search: rows assigned to a selected county, plus rows with a recorded
 * headquarters in the state and no county list (resolved by headquarters city afterwards).
 */
export function countyCandidateOr(
  stateCode: string | null | undefined,
  countySlugs: readonly string[] | null | undefined,
  options?: { narrowUnassigned?: boolean }
): string | null {
  const code = stateCode?.trim().toUpperCase() ?? '';
  if (!/^[A-Z]{2}$/.test(code)) return null;
  const slug = stateCodeToSlug(code);
  const counties = (countySlugs ?? [])
    .map((c) => c.trim().toLowerCase())
    .filter((c) => /^[a-z0-9-]+$/.test(c));
  if (!slug || !counties.length) return null;
  return [
    ...counties.map(
      (county) =>
        `coverage_counties.cs."[{\\"stateSlug\\":\\"${slug}\\",\\"countySlug\\":\\"${county}\\"}]"`
    ),
    options?.narrowUnassigned === false
      ? `headquarters.ilike."*, ${code}*"`
      : `and(headquarters.ilike."*, ${code}*",or(coverage_counties.is.null,coverage_counties.eq.[]))`,
  ].join(',');
}

/** True when a light candidate row can match the county filter (the full filter runs later). */
export function countyCandidateRowMatches(
  row: CountyCandidateRow,
  stateCode: string,
  countySlugs: readonly string[]
): boolean {
  const slug = stateCodeToSlug(stateCode);
  if (!slug) return false;
  const want = new Set(countySlugs.map((c) => c.toLowerCase()));
  const assigned = Array.isArray(row.coverage_counties)
    ? (row.coverage_counties as Array<{ stateSlug?: unknown; countySlug?: unknown }>)
    : [];
  if (
    assigned.some(
      (c) =>
        String(c?.stateSlug ?? '').toLowerCase() === slug &&
        want.has(String(c?.countySlug ?? '').toLowerCase())
    )
  ) {
    return true;
  }
  if (assigned.length > 0) return false;
  return resolvedHeadquartersCountySlugs({ headquarters: row.headquarters ?? '' }, stateCode).some((c) =>
    want.has(c)
  );
}

/**
 * Every candidate id for a county search, before pagination. The county match is applied to the
 * whole state/county pool, so totals and pages do not depend on an alphabetical pre-cap.
 */
async function queryCountyCandidateIds(
  stateCode: string,
  countySlugs: readonly string[]
): Promise<string[] | null> {
  const narrowed = await readCountyCandidateIds(stateCode, countySlugs, true);
  // The narrowed form nests and()/or(); if PostgREST rejects it, read the wider pool instead.
  // countyCandidateRowMatches gives the same result on either pool.
  return narrowed ?? readCountyCandidateIds(stateCode, countySlugs, false);
}

async function readCountyCandidateIds(
  stateCode: string,
  countySlugs: readonly string[],
  narrowUnassigned: boolean
): Promise<string[] | null> {
  const supabase = createAnonClient();
  const or = countyCandidateOr(stateCode, countySlugs, { narrowUnassigned });
  if (!supabase || !or) return null;

  const ids: string[] = [];
  for (let from = 0; from < COUNTY_CANDIDATE_MAX_ROWS; from += COUNTY_CANDIDATE_PAGE_ROWS) {
    const { data, error } = await supabase
      .from('companies')
      .select('id, headquarters, coverage_counties')
      .or(DIRECTORY_PUBLICATION_OR)
      .or(HELD_USDOT_OR)
      .or(or)
      .order('name', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + COUNTY_CANDIDATE_PAGE_ROWS - 1);
    if (error) {
      captureStatementTimeout(error, 'companies');
      logger.warn('directory.county_candidates.fetch_failed', {
        stateCode,
        narrowUnassigned,
        code: error.code,
        message: error.message,
      });
      return null;
    }
    const rows = (data ?? []) as unknown as CountyCandidateRow[];
    for (const row of rows) {
      if (row.id && countyCandidateRowMatches(row, stateCode, countySlugs)) ids.push(row.id);
    }
    if (rows.length < COUNTY_CANDIDATE_PAGE_ROWS) return ids;
  }
  logger.error('directory.county_candidates.bound_exceeded', {
    stateCode,
    max: COUNTY_CANDIDATE_MAX_ROWS,
  });
  return ids;
}

async function fetchCompaniesByIdChunks(ids: string[]): Promise<Company[]> {
  const out: Company[] = [];
  for (const chunk of chunkValues(ids, COUNTY_ID_FETCH_CHUNK)) {
    out.push(...(await fetchCompaniesByIds(chunk)));
  }
  return out;
}

async function queryRecordedHqPage(options: {
  offset: number;
  limit: number;
  filters: DirectoryFilterInput;
}): Promise<DbDirectoryPageResult | null> {
  const supabase = createAnonClient();
  const state = options.filters.recordedHqState?.trim().toUpperCase();
  if (!supabase || !state || !/^[A-Z]{2}$/.test(state)) return null;

  const started = Date.now();
  let query = supabase
    .from('companies')
    .select('id, headquarters', { count: 'exact' })
    .or(DIRECTORY_PUBLICATION_OR)
    .or(HELD_USDOT_OR)
    .ilike('headquarters', `%, ${state}%`)
    .order('name', { ascending: true })
    .order('usdot_number', { ascending: true })
    .range(0, 999);
  const types = recordedHqRoleTypes(options.filters.services);
  if (types?.length) query = query.in('entity_type', types);
  if (options.filters.onlyVerified) {
    query = query
      .not('usdot_number', 'is', null)
      .neq('usdot_number', '')
      .eq('authority_active', true);
    for (const condition of VERIFIED_CONDITIONS) query = query.or(condition);
  }

  const { data, count, error } = await query;
  if (error) {
    captureStatementTimeout(error, 'companies');
    logger.warn('directory.recorded_hq.fetch_failed', { state, code: error.code, message: error.message });
    throw new Error(`recorded-HQ query failed for ${state}`);
  }

  if ((count ?? 0) > 1000) {
    logger.error('directory.recorded_hq.candidate_bound_exceeded', { state, count });
    throw new Error(`recorded-HQ candidate bound exceeded for ${state}`);
  }
  // TH-DISCOVERY-003: recorded-headquarters CITY, same client-side-verified grain as the existing
  // recorded-headquarters STATE filter above -- a plain identity/address fact, never a service-
  // territory claim. Optional: when absent, city has no effect and this is unchanged.
  const city = options.filters.recordedHqCity?.trim() || null;
  const candidates = ((data ?? []) as Array<{ id: string; headquarters: string | null }>).filter(
    (row) =>
      extractStateCodeFromHeadquarters(row.headquarters ?? '') === state &&
      (!city || recordedCitiesMatch(city, extractCityFromHeadquarters(row.headquarters ?? '')))
  );
  const total = candidates.length;
  const ids = candidates
    .slice(options.offset, options.offset + options.limit)
    .map((row) => row.id)
    .filter(Boolean);
  const fetched = await fetchCompaniesByIds(ids);
  const companies = fetched.filter(
    (company) =>
      isDirectoryListedCompany(company) &&
      extractStateCodeFromHeadquarters(company.headquarters) === state &&
      (!city || recordedCitiesMatch(city, extractCityFromHeadquarters(company.headquarters)))
  );
  if (companies.length !== ids.length) {
    logger.error('directory.recorded_hq.semantic_mismatch', {
      state,
      requested: ids.length,
      accepted: companies.length,
    });
    throw new Error(`recorded-HQ publication/mapping mismatch for ${state}`);
  }
  lastDiagnostics = {
    engine: 'db',
    path: 'postgrest',
    dbMs: Date.now() - started,
    mapMs: 0,
    rowsFetched: candidates.length,
    total,
    materializedIntoNode: candidates.length,
  };
  return {
    companies: prepareCompaniesForDirectoryClient(companies),
    total,
    offset: options.offset,
    limit: options.limit,
    hasMore: options.offset + companies.length < total,
  };
}

function resolveOptionalDatabaseUrl(): string | null {
  const direct =
    process.env.SUPABASE_DB_URL?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    null;
  return direct;
}

type DirectoryIdPage = {
  total: number;
  ids: string[];
  path: 'rpc' | 'search-rerank' | 'postgrest' | 'pg';
};

async function queryViaPg(options: {
  offset: number;
  limit: number;
  filters: DirectoryFilterInput;
  excludeLocal: boolean;
  usdot: string | null;
  mc: string | null;
}): Promise<DirectoryIdPage | null> {
  const connectionString = resolveOptionalDatabaseUrl();
  if (!connectionString) return null;

  const { filters, offset, limit, excludeLocal, usdot, mc } = options;
  if (!isPlainReputationListing({ filters, excludeLocal, usdot, mc })) return null;

  try {
    const pg = await import('pg');
    const client = new pg.Client({
      connectionString,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 15_000,
      query_timeout: 30_000,
    });
    await client.connect();
    try {
      const narrow = await client.query<{
        company_id: string | null;
        total_count: number | string | null;
      }>(PLAIN_REPUTATION_LISTING_SQL, [offset, limit]);
      const page = readPlainListingPage(narrow.rows);
      return {
        total: page.total,
        ids: page.ids,
        path: 'pg',
      };
    } finally {
      await client.end().catch(() => undefined);
    }
  } catch (err) {
    logger.warn('directory.db_engine.pg_failed', {
      message: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

async function queryViaRpc(options: {
  offset: number;
  limit: number;
  filters: DirectoryFilterInput;
  excludeLocal: boolean;
  usdot: string | null;
  mc: string | null;
}): Promise<DirectoryIdPage | null> {
  // directory_query_page's p_only_verified also accepts a USDOT with unknown authority. The REST
  // page requires the stored flag, so counts and pages match the rows shown.
  if (options.filters.onlyVerified) return null;

  // Prefer direct SQL when available (scripts / local / Preview with DATABASE_URL).
  const viaPg = await queryViaPg(options);
  if (viaPg) return viaPg;

  // Default browse does not need directory_query_page. That function selects
  // every companies column, including google_data and public_scrape_data.
  // The narrow id page is ordered by name.
  if (isPlainReputationListing(options)) {
    const narrow = await queryPlainReputationViaPostgrest(options);
    if (narrow) return narrow;
  }

  return null;
}

/**
 * Plain name browse without a direct Postgres connection.
 * Pages by display name, then id. Does not read reputation_score.
 */
async function queryPlainReputationViaPostgrest(options: {
  offset: number;
  limit: number;
}): Promise<DirectoryIdPage | null> {
  const supabase = createAnonClient();
  if (!supabase) return null;

  const from = Math.max(options.offset, 0);
  const to = from + Math.max(options.limit, 0) - 1;
  const { data, error, count } = await supabase
    .from('companies')
    .select('id', { count: 'exact' })
    .or(DIRECTORY_PUBLICATION_OR)
    .or(HELD_USDOT_OR)
    .or('service_scope.is.null,service_scope.neq.intrastate')
    .order('name', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to);

  if (error) {
    captureStatementTimeout(error, 'companies');
    logger.warn('directory.db_engine.plain_postgrest_failed', {
      message: error.message,
      code: error.code,
    });
    return null;
  }

  const ids = ((data ?? []) as { id?: string }[])
    .map((row) => row.id)
    .filter((id): id is string => Boolean(id));
  return {
    total: count ?? ids.length,
    ids,
    path: 'postgrest',
  };
}

/**
 * PostgREST fallback when RPC is not yet migrated.
 * Handles default browse + simple filters; price sorts are best-effort.
 */
async function queryViaPostgrest(options: {
  offset: number;
  limit: number;
  filters: DirectoryFilterInput;
  excludeLocal: boolean;
  usdot: string | null;
  mc: string | null;
}): Promise<{ total: number; ids: string[]; path: 'postgrest' } | null> {
  const supabase = createAnonClient();
  if (!supabase) return null;

  const { filters, offset, limit, excludeLocal, usdot, mc } = options;
  const columns = 'id';
  let query = supabase
    .from('companies')
    .select(columns, { count: 'exact' })
    .or(DIRECTORY_PUBLICATION_OR)
    .or(HELD_USDOT_OR);

  if (excludeLocal) {
    // Match `service_scope IS DISTINCT FROM 'intrastate'`, including null and other scopes.
    query = query.or('service_scope.is.null,service_scope.neq.intrastate');
  }

  if (usdot) {
    query = query.eq('usdot_number', usdot);
  } else if (mc) {
    query = query.eq('mc_number', mc);
  } else if (filters.search?.trim()) {
    const q = filters.search.trim();
    query = query.or(
      `name.ilike.%${q}%,fmcsa_legal_name.ilike.%${q}%,slug.ilike.%${q.replace(/\s+/g, '-')}%`
    );
  }

  if (filters.minRating && filters.minRating > 0) {
    query = query.gte('overall_rating', filters.minRating);
  }
  if (filters.maxPrice && filters.maxPrice < 12000) {
    query = query.gt('avg_price_per_move', 0).lte('avg_price_per_move', filters.maxPrice);
  }
  if (filters.onlyFullService) {
    query = query.contains('services', ['Full Service']);
  }
  if (filters.onlyVerified) {
    query = query
      .not('usdot_number', 'is', null)
      .neq('usdot_number', '')
      .eq('authority_active', true);
    for (const condition of VERIFIED_CONDITIONS) query = query.or(condition);
  }
  const role = pickRoleFilter(filters.services);
  if (role === 'Local Mover') query = query.eq('service_scope', 'intrastate');
  else if (role) query = query.in('entity_type', exactRoleTypes(role));
  const stateOr = stateCoverageOr(filters.state);
  if (stateOr) query = query.or(stateOr);

  const sort = effectiveDirectorySort(filters.sort);
  switch (sort) {
    case 'name':
    case 'relevance':
      query = query.order('name', { ascending: true }).order('id', { ascending: true });
      break;
    case 'rating':
      query = query.order('overall_rating', { ascending: false }).order('id', { ascending: true });
      break;
    case 'reviews':
      query = query.order('review_count', { ascending: false }).order('id', { ascending: true });
      break;
    case 'price-low':
      query = query.order('avg_price_per_move', { ascending: true }).order('id', { ascending: true });
      break;
    case 'price-high':
      query = query.order('avg_price_per_move', { ascending: false }).order('id', { ascending: true });
      break;
    case 'years':
      query = query.order('years_in_business', { ascending: false }).order('id', { ascending: true });
      break;
    default:
      query = query.order('name', { ascending: true }).order('id', { ascending: true });
  }

  const isTextSearch = Boolean(filters.search?.trim()) && !usdot && !mc;
  const rangeFrom = isTextSearch ? 0 : offset;
  const rangeTo = isTextSearch
    ? Math.min(249, DIRECTORY_MAX_PAGE_LIMIT - 1)
    : offset + limit - 1;

  const { data, error, count } = await query.range(rangeFrom, rangeTo);
  if (error) {
    captureStatementTimeout(error, 'companies');
    logger.warn('directory.db_engine.postgrest_failed', {
      message: error.message,
      code: error.code,
    });
    return null;
  }

  const ids = ((data ?? []) as { id: string }[]).map((r) => r.id).filter(Boolean);
  return {
    total: count ?? ids.length,
    ids,
    path: 'postgrest',
  };
}

function applySearchRerank(
  companies: Company[],
  filters: DirectoryFilterInput,
  offset: number,
  limit: number
): DbDirectoryPageResult {
  const search = filters.search?.trim() ?? '';
  const visible = companies.filter(isDirectoryListedCompany);
  const scored = visible
    .map((company) => ({
      company,
      score: scoreCompanySearch(company, search, filters.scope),
    }))
    .filter((row) => row.score > 0)
    .sort((a, b) => {
      const ma = matchCompanyIdentity(a.company, search);
      const mb = matchCompanyIdentity(b.company, search);
      if (ma && mb) return compareIdentityCompanies(a.company, b.company, ma, mb);
      if (b.score !== a.score) return b.score - a.score;
      return a.company.id.localeCompare(b.company.id);
    });

  const filtered = scored.map((s) => s.company);
  // Also apply remaining non-DB filters (coverage, non-role services, specialties)
  const refined = refineClientFilters(filtered, filters);
  const page = refined.slice(offset, offset + limit);
  return {
    companies: prepareCompaniesForDirectoryClient(page),
    total: refined.length,
    offset,
    limit,
    hasMore: offset + page.length < refined.length,
  };
}

function refineClientFilters(
  companies: Company[],
  filters: DirectoryFilterInput
): Company[] {
  let result = filters.onlyVerified ? companies.filter(canShowVerifiedBadge) : companies;
  const extras = nonRoleServices(filters.services);
  if (extras.length) {
    result = result.filter((c) =>
      extras.some((svc) => companyMatchesServiceFilter(c, svc))
    );
  }

  const coverage = normalizeCoverageFilter({
    coverage: filters.coverage,
    coverageFilter: filters.coverageFilter,
    state: filters.state,
    counties: filters.counties,
  });
  if (coverage.mode !== 'any') {
    result = result.filter((c) => companyMatchesCoverageFilter(c, coverage));
  }

  if (filters.specialties?.length) {
    result = result.filter((c) => {
      const specialties = Array.isArray(c.specialties) ? c.specialties : [];
      return filters.specialties!.some((sp) =>
        specialties.some((cs) => String(cs).toLowerCase().includes(sp.toLowerCase()))
      );
    });
  }

  return result;
}

/**
 * DB-backed directory page query.
 * Materializes only the bounded result set (or bounded search candidates) into Node.
 * Does not call getUnifiedDirectoryCompanies() for the default interstate path.
 */
export async function queryDbDirectoryPage(options: {
  offset?: number;
  limit?: number;
  filters?: DirectoryFilterInput;
}): Promise<DbDirectoryPageResult> {
  const limit = Math.min(
    Math.max(options.limit ?? DIRECTORY_PAGE_SIZE, 1),
    DIRECTORY_MAX_PAGE_LIMIT
  );
  const offset = Math.max(options.offset ?? 0, 0);
  // The verified filter is withheld at this boundary: PostgREST cannot compare the stored FMCSA
  // record's USDOT with the row's, so a verified page and count would include rows the evidence
  // contract does not confirm (interstate-authority.ts). Any caller's flag is ignored.
  const filters: DirectoryFilterInput = { ...(options.filters ?? {}), onlyVerified: false };

  if (filters.services?.includes('Auto Transport')) {
    const startedAt = Date.now();
    const candidates = await fetchSourceBackedAutoTransportCompanies();
    const filtered = filterCompanies(candidates, filters).filter(isDirectoryListedCompany);
    const page = filtered.slice(offset, offset + limit);
    lastDiagnostics = {
      engine: 'db',
      path: 'source-auto',
      dbMs: Date.now() - startedAt,
      mapMs: 0,
      rowsFetched: candidates.length,
      total: filtered.length,
      materializedIntoNode: candidates.length,
    };
    return {
      companies: prepareCompaniesForDirectoryClient(page),
      total: filtered.length,
      offset,
      limit,
      hasMore: offset + page.length < filtered.length,
    };
  }

  if (filters.recordedHqState) {
    const recordedHq = await queryRecordedHqPage({ offset, limit, filters });
    if (recordedHq) return recordedHq;
  }

  if (!isSupabaseConfigured()) {
    lastDiagnostics = {
      engine: 'db',
      path: 'postgrest',
      dbMs: 0,
      mapMs: 0,
      rowsFetched: 0,
      total: 0,
      materializedIntoNode: 0,
    };
    return { companies: [], total: 0, offset, limit, hasMore: false };
  }

  const search = filters.search?.trim() ?? '';
  const classified = search ? classifySearchQuery(search) : null;
  const usdot = classified?.identifier?.namespace === 'DOT' ? classified.identifier.digits : null;
  const mc = classified?.identifier?.namespace === 'MC' ? classified.identifier.digits : null;

  const excludeLocal = !wantsLocalOrCounty(filters);
  const hybrid = needsHybridCoverage(filters);

  if (search && classified && !hybrid) {
    const t0 = Date.now();
    const loaded = await loadIdentityCandidates(classified, SEARCH_ALL_CANDIDATE_LIMIT);
    const scored = loaded.companies
      .map((company) => {
        const match = matchCompanyIdentity(company, classified.companyQuery, {
          identifierDigits: classified.identifier?.digits,
          namespace: classified.identifier?.namespace ?? null,
          locationHint: classified.locationHint?.label ?? classified.locationHint?.city,
        });
        return match ? { company, match } : null;
      })
      .filter((row): row is NonNullable<typeof row> => Boolean(row))
      .sort((a, b) =>
        compareIdentityCompanies(
          a.company,
          b.company,
          a.match,
          b.match,
          classified.locationHint?.label ?? classified.locationHint?.city
        )
      )
      .map((row) => row.company);
    const refined = refineClientFilters(scored, filters).filter(isDirectoryListedCompany);
    const page = refined.slice(offset, offset + limit);
    lastDiagnostics = {
      engine: 'db',
      path: 'search-rerank',
      dbMs: loaded.dbMs,
      mapMs: Date.now() - t0 - loaded.dbMs,
      rowsFetched: loaded.companies.length,
      total: refined.length,
      materializedIntoNode: loaded.companies.length,
    };
    return {
      companies: prepareCompaniesForDirectoryClient(page),
      total: refined.length,
      offset,
      limit,
      hasMore: offset + page.length < refined.length,
    };
  }

  // County search: the state/county pool is read in full (light columns), matched, then
  // paginated, so the count and pages cover every assigned mover, not an alphabetical slice.
  if (hybrid) {
    const coverage = normalizeCoverageFilter({
      coverage: filters.coverage,
      coverageFilter: filters.coverageFilter,
      state: filters.state,
      counties: filters.counties,
    });
    const t0 = Date.now();
    const candidateIds = await queryCountyCandidateIds(
      coverage.stateCode ?? '',
      coverage.countySlugs ?? []
    );
    const dbMs = Date.now() - t0;
    if (!candidateIds) {
      return { companies: [], total: 0, offset, limit, hasMore: false };
    }
    const tMap = Date.now();
    const mapped = await fetchCompaniesByIdChunks(candidateIds);
    const mapMs = Date.now() - tMap;
    const prepared = prepareCompaniesForDirectoryClient(mapped);
    const filtered = filterCompanies(prepared, filters, {
      headquartersCounties: resolvedHeadquartersCountySlugs,
    }).filter(isDirectoryListedCompany);
    const page = filtered.slice(offset, offset + limit);
    lastDiagnostics = {
      engine: 'db',
      path: 'hybrid-local',
      dbMs,
      mapMs,
      rowsFetched: candidateIds.length,
      total: filtered.length,
      materializedIntoNode: mapped.length,
    };
    return {
      companies: page,
      total: filtered.length,
      offset,
      limit,
      hasMore: offset + page.length < filtered.length,
    };
  }

  // Exact DB pagination — do not over-fetch (over-fetch overlaps adjacent pages).
  const t0 = Date.now();
  const rpc = await queryViaRpc({
    offset,
    limit,
    filters,
    excludeLocal,
    usdot,
    mc,
  });
  const result =
    rpc ??
    (await queryViaPostgrest({
      offset,
      limit,
      filters,
      excludeLocal,
      usdot,
      mc,
    }));
  const dbMs = Date.now() - t0;

  if (!result) {
    lastDiagnostics = {
      engine: 'db',
      path: 'postgrest',
      dbMs,
      mapMs: 0,
      rowsFetched: 0,
      total: 0,
      materializedIntoNode: 0,
    };
    return { companies: [], total: 0, offset, limit, hasMore: false };
  }

  const tMap = Date.now();
  const mapped = await fetchCompaniesByIds(result.ids);
  const mapMs = Date.now() - tMap;

  // Text search: Node reranks bounded candidates with scoreCompanySearch.
  if (result.path === 'search-rerank' || (search && !usdot && !mc)) {
    const page = applySearchRerank(mapped, filters, offset, limit);
    lastDiagnostics = {
      engine: 'db',
      path: 'search-rerank',
      dbMs,
      mapMs,
      rowsFetched: result.ids.length,
      total: page.total,
      materializedIntoNode: mapped.length,
    };
    return page;
  }

  // Publication state and identity holds are already excluded before LIMIT.
  // Drop a row that still fails that gate, and keep it out of this page's total.
  const listed = mapped.filter(isDirectoryListedCompany);
  const dropped = mapped.length - listed.length;
  let companies = refineClientFilters(listed, filters);
  const prepared = prepareCompaniesForDirectoryClient(companies).slice(0, limit);

  lastDiagnostics = {
    engine: 'db',
    path:
      result.path === 'postgrest'
        ? 'postgrest'
        : result.path === 'pg'
          ? 'pg'
          : 'rpc',
    dbMs,
    mapMs,
    rowsFetched: result.ids.length,
    total: result.total,
    materializedIntoNode: mapped.length,
  };

  // When we filtered out rows client-side, prefer DB total for pagination continuity
  // unless we dropped enough that page is short — then use prepared length for this page.
  const total = Math.max(result.total - dropped, prepared.length);
  return {
    companies: prepared,
    total,
    offset,
    limit,
    hasMore: offset + prepared.length < total,
  };
}
