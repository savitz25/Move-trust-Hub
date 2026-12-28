import { captureStatementTimeout } from '@/lib/observability/pg-timeout-capture';
import { associationIntegrity, projectCompanyAssociation } from '@/lib/fmcsa/association-integrity';
import 'server-only';

import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAnonKey, getSupabaseUrl, isSupabaseConfigured } from '@/lib/supabase/config';
import type { Database } from '@/types/supabase';
import { COMPANIES_DIRECTORY_TAG } from '@/lib/directory/revalidate-company';
import { logger } from '@/lib/logging/logger';
import { seedCompanies } from '@/data/seed-companies';
import { CompanyCatalogUnavailableError, seedDataEnabled } from '@/lib/companies/seed-data-mode';
import { normalizeCompanyForDisplay } from '@/lib/directory/normalize-company';
import { isCompaniesTableUnavailableError } from '@/lib/suggestions/companies-table-error';
import { getDirectoryCompanyViaRpc } from '@/lib/suggestions/publish-company-rpc';
import { buildCompanySlugBase, normalizeCompanyUsdot } from '@/lib/utils/company-slug';
import { slugifyCompanyName } from '@/lib/utils/slugify';
import { normalizeMc, normalizeUsdot } from '@/lib/trust/license-verification';
import type { ParsedCarrierNumber } from '@/lib/verify-dot/schema';
import {
  resolveDisplayBbbAccredited,
  resolveDisplayBbbRating,
  resolveGoogleDataFromRow,
  resolvePublicScrapeFromRow,
} from '@/lib/verification/display-enrichment';
import { extractFmcsaFieldsFromRow } from '@/lib/fmcsa/company-from-row';
import {
  applyRegulatoryEvidenceToCompany,
  decodeSafetyRating,
} from '@/lib/fmcsa/regulatory-evidence';
import {
  householdGoodsCargoListedFromRaw,
  SAFER_HHG_AUDIT_UNVERIFIED,
  saferHhgAuditFromRaw,
} from '@/lib/fmcsa/household-goods-cargo';
import { directoryComplaintEvidence } from '@/lib/fmcsa/complaint-evidence';
import { COMPANIES_LIST_PAGE_SIZE } from '@/lib/supabase/company-list-paging';
import {
  fmcsaRawBelongsToCanonicalUsdot,
  resolvePublicCompanyNameFromSources,
} from '@/lib/companies/public-display-name';
import { normalizeCompanyWebsiteUrl } from '@/lib/verification/normalize-website-url';
import type { Company } from '@/types';
import { isMissingEnrichmentColumnError } from '@/lib/suggestions/jsonb-payload';
import { finalizeCompanyEnrichmentForDisplay } from '@/lib/verification/company-display-enrichment';
import { SHOW_STORED_GOOGLE_PLACES_CONTENT } from '@/lib/verification/third-party-content';
import {
  applyRatingProvenance,
  attributeListedCompanies,
  directoryHolderLookupBound,
  googleObservationTimestamp,
  hasSharedLocationEvidence,
  isRejectedGoogleListing,
  PLACE_HOLDER_READ_LIMIT,
  type HolderEnumeration,
  type PlaceHolder,
} from '@/lib/verification/rating-provenance';
import { isSeoIndexableCompany } from '@/lib/provider/publication';
import { isSitemapExcludedHoldProfile } from '@/lib/seo/sitemap-hold-profiles';
import type { PublicationState } from '@/lib/provider/types';

function createAnonSupabaseClient() {
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();
  if (!url || !anonKey) return null;
  try {
    return createSupabaseClient<Database>(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } catch (err) {
    logger.warn('companies.supabase_client_init_failed', {
      message: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

function parseUsdotFromSlugInput(input: string): string | null {
  const dotPrefix = input.match(/^dot-(\d{3,8})$/i);
  const digits = dotPrefix?.[1] ?? (/^\d{3,8}$/.test(input) ? input : null);
  if (!digits) return null;
  const stripped = digits.replace(/^0+/, '');
  return stripped.length >= 3 ? stripped : null;
}

const EMPTY_RATING_BREAKDOWN: Company['ratingBreakdown'] = {
  fiveStar: 0,
  fourStar: 0,
  threeStar: 0,
  twoStar: 0,
  oneStar: 0,
};

/**
 * Safe directory/profile projection for production Supabase.
 *
 * IMPORTANT: Production packs Google Places enrichment into `verification_sources.google`
 * (legacy `google_data` / `public_scrape_data` columns often do not exist).
 * Those optional columns must NOT be in the default select — a missing column makes
 * PostgREST reject the whole query, and the previous core fallback dropped
 * verification_sources, so profiles always showed “Google Places data is not loaded”.
 */
/**
 * Safe projection that must succeed even when optional contact columns lag migrations.
 * Google Places snapshots live in verification_sources (always selected).
 * phone / email / physical_address are optional extras appended when available.
 */
const COMPANY_LIST_BASE_COLUMNS = [
  'id',
  'slug',
  'name',
  'logo',
  'short_description',
  'founded_year',
  'headquarters',
  'website',
  'usdot_number',
  'mc_number',
  'fmcsa_legal_name',
  'fmcsa_safety_rating',
  'fmcsa_complaints',
  'fmcsa_shipments',
  'fmcsa_last_checked',
  'authority_active',
  'out_of_service',
  'complaints_last_12m',
  'revocation_date',
  'data_hash',
  'entity_type',
  'fmcsa_raw',
  'bbb_rating',
  'bbb_accredited',
  'bbb_last_checked',
  'complaints_last_36m',
  'bbb_customer_reviews',
  'bbb_data_hash',
  'bbb_business_id',
  'bbb_alert_count',
  'overall_rating',
  'review_count',
  'reputation_score',
  'years_in_business',
  'avg_price_per_move',
  'price_range',
  'coverage',
  'services',
  'specialties',
  'rating_breakdown',
  'is_verified',
  'last_updated',
  // Google Places + BBB scrape snapshots live here in production.
  'verification_sources',
].join(', ');

/** Intrastate / local coverage — may lag behind contact columns on older DBs. */
const COMPANY_SCOPE_COLUMNS = 'service_scope, coverage_counties';

/**
 * Progressive projections. Missing optional columns must NOT drop the whole list.
 * Order: richest (scope + contacts) → scope only → contacts only → base.
 */
const COMPANY_PUBLICATION_COLUMNS = 'publication_state, indexable, legacy_directory_row';

const COMPANY_LIST_PROJECTIONS = [
  `${COMPANY_LIST_BASE_COLUMNS}, ${COMPANY_SCOPE_COLUMNS}, phone, email, physical_address, ${COMPANY_PUBLICATION_COLUMNS}`,
  `${COMPANY_LIST_BASE_COLUMNS}, ${COMPANY_SCOPE_COLUMNS}, phone, email, physical_address`,
  `${COMPANY_LIST_BASE_COLUMNS}, ${COMPANY_SCOPE_COLUMNS}, phone, physical_address`,
  `${COMPANY_LIST_BASE_COLUMNS}, ${COMPANY_SCOPE_COLUMNS}, phone`,
  `${COMPANY_LIST_BASE_COLUMNS}, ${COMPANY_SCOPE_COLUMNS}`,
  `${COMPANY_LIST_BASE_COLUMNS}, phone, email, physical_address`,
  `${COMPANY_LIST_BASE_COLUMNS}, phone, physical_address`,
  `${COMPANY_LIST_BASE_COLUMNS}, phone`,
  `${COMPANY_LIST_BASE_COLUMNS}, physical_address`,
  COMPANY_LIST_BASE_COLUMNS,
] as const;

const COMPANY_LIST_CORE_COLUMNS = COMPANY_LIST_PROJECTIONS[0];

/**
 * Optional legacy enrichment columns.
 * Production currently packs Places/BBB into verification_sources (google_data
 * often does not exist). We still try legacy columns once, then cache the result.
 *
 * COMPANY_LIST_ENRICHMENT=1 → always try legacy columns first
 * COMPANY_LIST_ENRICHMENT=0 → never try legacy columns
 * unset → auto-detect (try once per process)
 */
type EnrichmentColumnState = 'unknown' | 'available' | 'missing';

let enrichmentColumnState: EnrichmentColumnState =
  process.env.COMPANY_LIST_ENRICHMENT === '1'
    ? 'available'
    : process.env.COMPANY_LIST_ENRICHMENT === '0'
      ? 'missing'
      : 'unknown';

export function markEnrichmentColumnsMissing(): void {
  enrichmentColumnState = 'missing';
}

export function markEnrichmentColumnsAvailable(): void {
  enrichmentColumnState = 'available';
}

export const COMPANY_LIST_COLUMNS =
  enrichmentColumnState === 'available'
    ? [COMPANY_LIST_CORE_COLUMNS, 'google_data', 'public_scrape_data'].join(', ')
    : COMPANY_LIST_CORE_COLUMNS;

/** Try projections until PostgREST accepts the select (handles lagging migrations). */
export function companyListProjectionCandidates(
  includeLegacyEnrichment?: boolean
): string[] {
  const wantLegacy =
    includeLegacyEnrichment === true ||
    (includeLegacyEnrichment !== false && enrichmentColumnState !== 'missing');

  if (wantLegacy) {
    return [
      `${COMPANY_LIST_PROJECTIONS[0]}, google_data, public_scrape_data`,
      ...COMPANY_LIST_PROJECTIONS,
    ];
  }
  return [...COMPANY_LIST_PROJECTIONS];
}

function noteProjectionOutcome(columns: string, error: { message?: string; code?: string } | null) {
  const triedLegacy =
    columns.includes('google_data') || columns.includes('public_scrape_data');
  if (!error && triedLegacy) {
    markEnrichmentColumnsAvailable();
    return;
  }
  if (
    error &&
    triedLegacy &&
    (error.code === '42703' ||
      error.code === 'PGRST204' ||
      isMissingEnrichmentColumnError(error.message) ||
      /google_data|public_scrape_data/i.test(error.message ?? ''))
  ) {
    markEnrichmentColumnsMissing();
  }
}

/** Company fields from fmcsa_raw._safer_hhg_audit. An audit for another USDOT is ignored. */
function saferHhgAuditFields(
  raw: unknown,
  usdot: string | null | undefined,
  rawMatchesCanonical: boolean
): Pick<Company, 'saferHhgAuditCategory' | 'saferHhgAuditOutOfService' | 'saferHhgAuditLookedUpAt'> {
  const audit = saferHhgAuditFromRaw(raw, usdot ?? null);
  // An audit with no USDOT of its own takes the carrier record's. Another carrier's is unverified.
  if (audit && !audit.usdot && !rawMatchesCanonical) {
    return {
      saferHhgAuditCategory: SAFER_HHG_AUDIT_UNVERIFIED,
      saferHhgAuditOutOfService: false,
      saferHhgAuditLookedUpAt: null,
    };
  }
  return {
    saferHhgAuditCategory: audit?.category ?? null,
    saferHhgAuditOutOfService: audit?.outOfService === true,
    saferHhgAuditLookedUpAt: audit?.lookedUpAt ?? audit?.saferDataAsOf ?? null,
  };
}

/** Map a public.companies row → Company display model. Shared by list + DB directory engine. */
export function mapCompanyRow(
  row: Record<string, unknown>,
  options?: {
    samePlaceHolders?: PlaceHolder[];
    holderEnumeration?: HolderEnumeration;
  }
): Company {
  const baseServices = (row.services as Company['services']) || [];
  const rawMatchesCanonical = fmcsaRawBelongsToCanonicalUsdot(
    row.fmcsa_raw,
    row.usdot_number as string | null | undefined
  );
  const rowForFmcsa = rawMatchesCanonical ? row : { ...row, fmcsa_raw: null };
  const fmcsaFields = extractFmcsaFieldsFromRow(rowForFmcsa, baseServices);
  // Prefer FMCSA DBA over legal entity name for all public list/profile surfaces.
  const publicNames = resolvePublicCompanyNameFromSources({
    storedName: row.name as string,
    fmcsaLegalName: row.fmcsa_legal_name as string | null | undefined,
    fmcsaRaw: rawMatchesCanonical ? row.fmcsa_raw : undefined,
    canonicalUsdot: row.usdot_number as string | null | undefined,
  });

  const vs =
    row.verification_sources && typeof row.verification_sources === 'object'
      ? (row.verification_sources as Record<string, unknown>)
      : null;
  const googleFromSources =
    vs?.google && typeof vs.google === 'object'
      ? (vs.google as { website_url?: string | null; phone?: string | null })
      : null;

  const phoneResolved =
    fmcsaFields.phone ||
    (typeof row.phone === 'string' ? row.phone.trim() : '') ||
    (SHOW_STORED_GOOGLE_PLACES_CONTENT ? googleFromSources?.phone : null) ||
    null;
  const websiteRaw =
    (typeof row.website === 'string' ? row.website.trim() : '') ||
    googleFromSources?.website_url?.trim() ||
    '';
  const websiteResolved = normalizeCompanyWebsiteUrl(websiteRaw) || websiteRaw;

  // Keep the stored Google snapshot intact. Do not copy overall_rating
  // into a synthetic Places record; card and profile select one observation later.
  const googleData = resolveGoogleDataFromRow(row);
  const publicScrapeData = resolvePublicScrapeFromRow(row);
  const dbRating = Number(row.overall_rating) || 0;
  const dbReviews =
    row.review_count == null || row.review_count === ''
      ? null
      : Number.isFinite(Number(row.review_count)) && Number(row.review_count) >= 0
        ? Number(row.review_count)
        : null;
  const googleOk =
    (googleData?.status === 'ok' || googleData?.status == null) &&
    googleData != null &&
    ((googleData.rating != null && googleData.rating > 0) ||
      (googleData.review_count != null && googleData.review_count > 0));
  // Strict BBB: never surface letter grades from companies.bbb_rating alone
  // when public scrape did not confirm a real bbb.org profile match.
  const bbbRating = resolveDisplayBbbRating(
    publicScrapeData,
    row.bbb_rating as string | null | undefined
  );
  const bbbAccredited = resolveDisplayBbbAccredited(
    publicScrapeData,
    row.bbb_accredited as boolean | null | undefined
  );

  const matchedRaw =
    rawMatchesCanonical && row.fmcsa_raw && typeof row.fmcsa_raw === 'object'
      ? (row.fmcsa_raw as Record<string, unknown>)
      : null;
  const fmcsaSafetyRating =
    decodeSafetyRating(row.fmcsa_safety_rating as string | null | undefined) ?? 'Not Rated';

  // Prefer street-level Places address when FMCSA/physical is empty or city-only.
  const fmcsaAddr = (fmcsaFields.physicalAddress || '').trim();
  const googleAddr =
    SHOW_STORED_GOOGLE_PLACES_CONTENT &&
    googleOk &&
    googleData?.formatted_address?.trim() &&
    !isRejectedGoogleListing(googleData, {
      id: String(row.id ?? ''),
      name: publicNames.publicName,
      legalName: publicNames.legalName,
      usdotNumber: typeof row.usdot_number === 'string' ? row.usdot_number : '',
      website: websiteResolved,
      phone: phoneResolved,
      headquarters: typeof row.headquarters === 'string' ? row.headquarters : '',
    })
      ? googleData.formatted_address.trim()
      : '';
  const physicalAddressResolved =
    (fmcsaAddr.length > 12 && /\d/.test(fmcsaAddr) ? fmcsaAddr : '') ||
    googleAddr ||
    fmcsaAddr ||
    null;

  const complaintEvidence = directoryComplaintEvidence(matchedRaw);
  const verifiedComplaints = complaintEvidence?.count ?? null;
  const mapped = normalizeCompanyForDisplay({
    id: row.id as string,
    slug: row.slug as string,
    // Prefer DBA over legal entity name for all public directory surfaces.
    name: publicNames.publicName,
    logo: (row.logo as string) || undefined,
    shortDescription: (row.short_description as string) || '',
    description: (row.description as string) || '',
    foundedYear: (row.founded_year as number) || 0,
    headquarters: (row.headquarters as string) || '',
    website: websiteResolved,
    physicalAddress: physicalAddressResolved,
    phone: phoneResolved || null,
    email: (typeof row.email === 'string' ? row.email.trim() : null) || null,
    serviceScope:
      row.service_scope === 'intrastate'
        ? 'intrastate'
        : row.service_scope === 'interstate'
          ? 'interstate'
          : // Column missing / null — leave unset so type badges can infer Local vs Carrier
            null,
    coverageCounties: Array.isArray(row.coverage_counties)
      ? (row.coverage_counties as Company['coverageCounties'])
      : [],
    usdotNumber: (row.usdot_number as string) || '',
    mcNumber: (row.mc_number as string) || '',
    identifierIntegrity: associationIntegrity({id:String(row.id),usdot:row.usdot_number as string,mc:row.mc_number as string,checkedAt:row.fmcsa_last_checked as string,fingerprint:row.data_hash as string}),
    fmcsaLegalName: publicNames.legalName,
    fmcsaRaw: matchedRaw,
    complaintEvidence,
    fmcsaSafetyRating,
    fmcsaComplaints: verifiedComplaints ?? 0,
    fmcsaComplaintsRecorded: verifiedComplaints != null,
    fmcsaShipments: (row.fmcsa_shipments as number) || 0,
    fmcsaLastChecked: (row.fmcsa_last_checked as string) || null,
    authorityActive: row.authority_active as boolean | null | undefined,
    outOfService: Boolean(row.out_of_service),
    complaintsLast12m: (row.complaints_last_12m as number) ?? (row.fmcsa_complaints as number) ?? 0,
    revocationDate: (row.revocation_date as string) || null,
    fmcsaDataHash: (row.data_hash as string) || null,
    bbbRating,
    bbbAccredited,
    bbbLastChecked: (row.bbb_last_checked as string) || null,
    complaintsLast36m: (row.complaints_last_36m as number) ?? 0,
    bbbCustomerReviews: (row.bbb_customer_reviews as number) ?? 0,
    bbbDataHash: (row.bbb_data_hash as string) || null,
    bbbBusinessId: (row.bbb_business_id as string) || null,
    bbbAlertCount: (row.bbb_alert_count as number) ?? 0,
    overallRating: 0,
    reviewCount: 0,
    reputationScore: (row.reputation_score as number) || 0,
    yearsInBusiness: (row.years_in_business as number) || 0,
    avgPricePerMove: (row.avg_price_per_move as number) || 0,
    priceRange: (row.price_range as string) || '',
    coverage: (row.coverage as Company['coverage']) || 'Continental US',
    coverageListed: typeof row.coverage === 'string' && row.coverage.trim().length > 0,
    householdGoodsCargoListed: householdGoodsCargoListedFromRaw(rowForFmcsa.fmcsa_raw),
    // Read from the stored row: rowForFmcsa blanks another carrier's record, and an audit in
    // it would then look like "no audit on file".
    ...saferHhgAuditFields(
      row.fmcsa_raw,
      row.usdot_number as string | null | undefined,
      rawMatchesCanonical
    ),
    services: fmcsaFields.services,
    entityType: fmcsaFields.entityType,
    usdotStatus: fmcsaFields.usdotStatus,
    powerUnits: fmcsaFields.powerUnits,
    specialties: (row.specialties as string[]) || [],
    ratingBreakdown:
      (row.rating_breakdown as Company['ratingBreakdown']) ?? EMPTY_RATING_BREAKDOWN,
    isVerified: Boolean(row.is_verified),
    lastUpdated: (row.last_updated as string)?.slice?.(0, 10) || '',
    publicationState:
      typeof row.publication_state === 'string'
        ? (row.publication_state as Company['publicationState'])
        : null,
    indexable: typeof row.indexable === 'boolean' ? row.indexable : null,
    googleData,
    publicScrapeData,
  });
  const withHolders =
    options?.samePlaceHolders && options.holderEnumeration
      ? {
          ...mapped,
          placeAssociationContext: {
            holders: options.samePlaceHolders,
            enumeration: options.holderEnumeration,
            ...(googleObservationTimestamp(googleData?.last_fetched)
              ? { googleFetchedAt: googleObservationTimestamp(googleData?.last_fetched) }
              : {}),
          },
        }
      : mapped;
  return applyRatingProvenance(finalizeCompanyEnrichmentForDisplay(applyRegulatoryEvidenceToCompany(withHolders)), {
    storedRating: dbRating,
    storedReviewCount: dbReviews,
    realBusiness: true,
    samePlaceHolders: options?.samePlaceHolders,
    holderEnumeration: options?.holderEnumeration,
  });
}

const COMPANIES_FETCH_TIMEOUT_MS = 20_000;

async function selectCompanyList(
  supabase: NonNullable<ReturnType<typeof createAnonSupabaseClient>>,
  columns: string
) {
  const rows: unknown[] = [];
  let from = 0;
  while (from < 20_000) {
    const to = from + COMPANIES_LIST_PAGE_SIZE - 1;
    const page = await supabase
      .from('companies')
      .select(columns)
      .order('reputation_score', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);
    if (page.error) {
      captureStatementTimeout(page.error, 'companies');
      return page;
    }
    const data = page.data ?? [];
    rows.push(...data);
    if (data.length < COMPANIES_LIST_PAGE_SIZE) {
      return { ...page, data: rows };
    }
    from += COMPANIES_LIST_PAGE_SIZE;
  }
  return {
    data: rows,
    error: null,
    count: null,
    status: 200,
    statusText: 'OK',
  };
}

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          logger.warn('companies.fetch_timeout', { label, ms });
          resolve(null);
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isSchemaColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    isMissingEnrichmentColumnError(error.message)
  );
}

export function applyLegacyListSnapshots(
  rows: Record<string, unknown>[],
  snapshots: ReadonlyMap<string, { google_data: unknown; public_scrape_data: unknown }>
): Record<string, unknown>[] {
  if (snapshots.size === 0) return rows;
  return rows.map((row) => {
    const id = typeof row.id === 'string' ? row.id : '';
    const extra = id ? snapshots.get(id) : undefined;
    if (!extra) return row;
    return {
      ...row,
      google_data: extra.google_data,
      public_scrape_data: extra.public_scrape_data,
    };
  });
}

/**
 * Runs inside unstable_cache, so it throws when the read fails or comes back empty. It never
 * returns the seed list: a cached seed list is small enough to store, the live list is not,
 * and the stored copy would then be served until someone purges the tag.
 */
async function fetchCompaniesFromDatabase(): Promise<Company[]> {
  const supabase = createAnonSupabaseClient();
  if (!supabase) throw new Error('companies read: no database client');

  const projections = companyListProjectionCandidates(false);

  let data: unknown[] | null = null;
  let error: { code?: string; message?: string } | null = null;

  for (let i = 0; i < projections.length; i++) {
    const cols = projections[i]!;
    const result = await withTimeout(
      selectCompanyList(supabase, cols),
      COMPANIES_FETCH_TIMEOUT_MS,
      `proj-${i}`
    );
    if (!result) {
      // Timeout — try next projection only if first timed out under load
      if (i === 0) throw new Error('companies read timed out');
      continue;
    }
    captureStatementTimeout(result.error, 'companies');
    noteProjectionOutcome(cols, result.error);
    if (result.error && isSchemaColumnError(result.error)) {
      logger.warn('companies.fetch_projection_retry', {
        projection: i,
        code: result.error.code,
        message: result.error.message,
      });
      error = result.error;
      continue;
    }
    data = result.data;
    error = result.error;
    break;
  }

  if (error) {
    const msg = error.message ?? '';
    const missingTable =
      msg.includes('does not exist') ||
      msg.includes('schema cache') ||
      error.code === '42P01';
    logger.error('companies.fetch_failed', {
      code: error.code,
      message: error.message,
      missingTable,
      hint: missingTable
        ? 'Run supabase/migrations/20260708140000_ensure_companies_directory.sql'
        : undefined,
    });
    if (isSchemaColumnError(error)) {
      markEnrichmentColumnsMissing();
    }
    throw new Error(`companies read failed: ${error.code ?? 'unknown'}`);
  }

  if (!data?.length) {
    logger.warn('companies.fetch_empty', {
      hint: 'public.companies has no rows; serving seed fallback until movers are published',
    });
    throw new Error('companies read returned no rows');
  }

  const records = (data as Record<string, unknown>[]).map((row) => ({ ...row }));
  // The not-null blob follow-up still runs when those two rows are empty.
  // The catalog fetch does not issue it.
  return records
    .map((row) => {
      try {
        return mapCompanyRow(row);
      } catch (err) {
        logger.warn('companies.map_row_failed', {
          id: (row as Record<string, unknown>).id,
          message: err instanceof Error ? err.message : String(err),
        });
        return null;
      }
    })
    .filter((company): company is Company => company !== null);
}

const getCompaniesDataCached = unstable_cache(
  fetchCompaniesFromDatabase,
  // v11: display-enrichment resolver + strict BBB grades + progressive legacy columns
  ['companies-directory-v21-no-seed'],
  { tags: [COMPANIES_DIRECTORY_TAG], revalidate: 300 }
);

/**
 * The live company list, or a throw when it cannot be read. Never the seed list.
 * Use it inside another unstable_cache, so a failed read cannot be stored one layer up.
 */
export const getCompaniesStrict = cache(async (): Promise<Company[]> => {
  // Re-project cache hits too: a pre-release cached Company must not restore a reviewed MC.
  return (await getCompaniesDataCached()).map(projectCompanyAssociation);
});

/**
 * Cached server-side company fetch — use in Server Components and generateMetadata.
 * Throws CompanyCatalogUnavailableError when the live list cannot be read. The seed list
 * stands in only when seed data is explicitly enabled (local development and tests).
 */
export const getCompaniesCached = cache(async (): Promise<Company[]> => {
  try {
    return await getCompaniesStrict();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (seedDataEnabled()) return [...seedCompanies];
    logger.error('companies.catalog_unavailable', { message });
    throw new CompanyCatalogUnavailableError(`company catalog unavailable: ${message}`);
  }
});

/**
 * What an A to Z list needs: the id, and the fields that decide the public name.
 * No whole JSON column, so the scan stays small.
 */
const COMPANY_NAME_INDEX_COLUMNS = [
  'id',
  'slug',
  'name',
  'fmcsa_legal_name',
  'usdot_number',
  'raw_dba:fmcsa_raw->>dbaName',
  'raw_dba_snake:fmcsa_raw->>dba_name',
  'raw_dba_long:fmcsa_raw->>doingBusinessAsName',
  'raw_legal:fmcsa_raw->>legalName',
  'raw_legal_snake:fmcsa_raw->>legal_name',
  'raw_name:fmcsa_raw->>name',
  'raw_dot:fmcsa_raw->>dotNumber',
  'raw_dot_snake:fmcsa_raw->>dot_number',
  'raw_usdot:fmcsa_raw->>usdot',
  'raw_carrier_dot:fmcsa_raw->carrier->>dotNumber',
  'raw_carrier_dot_snake:fmcsa_raw->carrier->>dot_number',
  'raw_content_carrier_dot:fmcsa_raw->content->carrier->>dotNumber',
  'raw_content_carrier_dot_snake:fmcsa_raw->content->carrier->>dot_number',
  'raw_content_dot:fmcsa_raw->content->>dotNumber',
  'raw_content_dot_snake:fmcsa_raw->content->>dot_number',
].join(', ');

export type CompanyNameIndexEntry = { id: string; slug: string; name: string };

/** Same public name as mapCompanyRow, from the name index columns only. */
export function companyNameIndexEntry(row: Record<string, unknown>): CompanyNameIndexEntry {
  const fmcsaRaw = {
    dbaName: row.raw_dba,
    dba_name: row.raw_dba_snake,
    doingBusinessAsName: row.raw_dba_long,
    legalName: row.raw_legal,
    legal_name: row.raw_legal_snake,
    name: row.raw_name,
    dotNumber: row.raw_dot,
    dot_number: row.raw_dot_snake,
    usdot: row.raw_usdot,
    carrier: { dotNumber: row.raw_carrier_dot, dot_number: row.raw_carrier_dot_snake },
    content: {
      dotNumber: row.raw_content_dot,
      dot_number: row.raw_content_dot_snake,
      carrier: {
        dotNumber: row.raw_content_carrier_dot,
        dot_number: row.raw_content_carrier_dot_snake,
      },
    },
  };
  return {
    id: String(row.id ?? ''),
    slug: String(row.slug ?? ''),
    name: resolvePublicCompanyNameFromSources({
      storedName: row.name as string,
      fmcsaLegalName: row.fmcsa_legal_name as string | null | undefined,
      fmcsaRaw,
      canonicalUsdot: row.usdot_number as string | null | undefined,
    }).publicName,
  };
}

export function compareCompanyNames(
  a: { name: string; slug: string },
  b: { name: string; slug: string }
): number {
  return a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug);
}

const COMPANIES_BY_ID_CHUNK = 24;
const FIRST_COMPANIES_MAX_READS = 10;

/** Full rows for a few ids. Throws, so a caller's cache never stores a partial answer. */
async function fetchCompanyRowsByIds(
  supabase: NonNullable<ReturnType<typeof createAnonSupabaseClient>>,
  ids: string[]
): Promise<Company[]> {
  let lastError = 'unknown';
  for (const columns of companyListProjectionCandidates(false)) {
    const { data, error } = await supabase.from('companies').select(columns).in('id', ids);
    if (!error) {
      return ((data ?? []) as unknown as Record<string, unknown>[])
        .map((row) => projectCompanyAssociation(mapCompanyRow(row)))
        .sort(compareCompanyNames);
    }
    captureStatementTimeout(error, 'companies');
    lastError = error.code ?? error.message;
    if (!isSchemaColumnError(error)) break;
  }
  throw new Error(`companies by id read failed: ${lastError}`);
}

/**
 * The first `limit` companies A to Z that `keep` accepts. One narrow scan orders the names,
 * then full rows are read only for the companies near the top. Throws when a read fails or
 * nothing is found: call it inside unstable_cache and fall back outside.
 */
export async function readFirstCompaniesByName(options: {
  limit: number;
  keep: (company: Company) => boolean;
}): Promise<Company[]> {
  const supabase = createAnonSupabaseClient();
  if (!supabase) throw new Error('company name index: no database client');
  const index = await withTimeout(
    selectCompanyList(supabase, COMPANY_NAME_INDEX_COLUMNS),
    COMPANIES_FETCH_TIMEOUT_MS,
    'name-index'
  );
  if (!index) throw new Error('company name index timed out');
  if (index.error) throw new Error(`company name index failed: ${index.error.code ?? 'unknown'}`);
  const names = ((index.data ?? []) as unknown as Record<string, unknown>[])
    .map(companyNameIndexEntry)
    .filter((entry) => entry.id && entry.slug)
    .sort(compareCompanyNames);

  const found: Company[] = [];
  for (let read = 0; read < FIRST_COMPANIES_MAX_READS; read += 1) {
    const from = read * COMPANIES_BY_ID_CHUNK;
    const ids = names.slice(from, from + COMPANIES_BY_ID_CHUNK).map((entry) => entry.id);
    if (!ids.length) break;
    found.push(...(await fetchCompanyRowsByIds(supabase, ids)).filter(options.keep));
    if (found.length >= options.limit) break;
  }
  if (!found.length) throw new Error('company name index returned no companies');
  return found.slice(0, options.limit);
}

/** One slug for a directory id. Does not load the catalog or Google JSON. */
export async function getCompanySlugById(companyId: string): Promise<string | null> {
  const id = companyId.trim();
  if (!id) return null;
  const fromSeed = () =>
    seedDataEnabled() ? seedCompanies.find((company) => company.id === id)?.slug ?? null : null;
  if (!isSupabaseConfigured()) return fromSeed();
  const supabase = createAnonSupabaseClient();
  if (!supabase) return fromSeed();
  const { data, error } = await supabase.from('companies').select('slug').eq('id', id).maybeSingle();
  captureStatementTimeout(error, 'companies');
  if (!error && data?.slug) return data.slug;
  return null;
}

export type CompanySitemapEntry = {
  slug: string;
  lastUpdated: string;
};

async function fetchIndexableCompanySitemapEntries(): Promise<CompanySitemapEntry[]> {
  if (!isSupabaseConfigured() && !seedDataEnabled()) {
    throw new CompanyCatalogUnavailableError('company sitemap entries: no database configured');
  }
  if (!isSupabaseConfigured()) {
    return seedCompanies
      .filter((company) => isSeoIndexableCompany(company) && !isSitemapExcludedHoldProfile(company.slug))
      .map((company) => ({ slug: company.slug, lastUpdated: company.lastUpdated }));
  }
  const supabase = createAnonSupabaseClient();
  if (!supabase) {
    if (!seedDataEnabled()) {
      throw new CompanyCatalogUnavailableError('company sitemap entries: no database client');
    }
    return seedCompanies
      .filter((company) => isSeoIndexableCompany(company) && !isSitemapExcludedHoldProfile(company.slug))
      .map((company) => ({ slug: company.slug, lastUpdated: company.lastUpdated }));
  }
  const entries: CompanySitemapEntry[] = [];
  let from = 0;
  while (from < 20_000) {
    const to = from + COMPANIES_LIST_PAGE_SIZE - 1;
    const page = await supabase
      .from('companies')
      .select('slug, last_updated, publication_state, indexable')
      .order('id', { ascending: true })
      .range(from, to);
    captureStatementTimeout(page.error, 'companies');
    // All or nothing: a partial list must not be cached as the sitemap entries.
    if (page.error || !page.data) {
      throw new CompanyCatalogUnavailableError(
        `company sitemap entries read failed: ${page.error?.message ?? 'no data'}`
      );
    }
    for (const row of page.data as Array<{
      slug: string;
      last_updated: string | null;
      publication_state: string | null;
      indexable: boolean | null;
    }>) {
      if (
        !isSeoIndexableCompany({
          indexable: row.indexable,
          publicationState: row.publication_state as PublicationState | null,
        })
      ) {
        continue;
      }
      if (!row.slug?.trim() || isSitemapExcludedHoldProfile(row.slug)) continue;
      entries.push({
        slug: row.slug,
        lastUpdated: row.last_updated?.slice?.(0, 10) || new Date().toISOString().slice(0, 10),
      });
    }
    if (page.data.length < COMPANIES_LIST_PAGE_SIZE) break;
    from += COMPANIES_LIST_PAGE_SIZE;
  }
  return entries;
}

export const getIndexableCompanySitemapEntries = unstable_cache(
  fetchIndexableCompanySitemapEntries,
  ['company-sitemap-entries-v3-hold-exclusions'],
  { tags: [COMPANIES_DIRECTORY_TAG], revalidate: 300 }
);

function holderFromProfileRow(row: Record<string, unknown>, placeId: string): PlaceHolder | null {
  const id = typeof row.id === 'string' ? row.id : '';
  if (!id) return null;
  const google = resolveGoogleDataFromRow(row);
  return {
    companyId: id,
    companyName: typeof row.name === 'string' ? row.name : '',
    legalName: typeof row.fmcsa_legal_name === 'string' ? row.fmcsa_legal_name : null,
    usdotNumber: typeof row.usdot_number === 'string' ? row.usdot_number : null,
    website: typeof row.website === 'string' ? row.website : null,
    headquarters: typeof row.headquarters === 'string' ? row.headquarters : null,
    placeId,
    placeName: google?.name ?? null,
    formattedAddress: google?.formatted_address ?? null,
    sharedLocationEvidence: hasSharedLocationEvidence(google)
      ? google?.shared_location_evidence ?? null
      : null,
  };
}

/**
 * One profile read of rows that already store this place id.
 * A failed, ambiguous, or capped read is not treated as an empty claim.
 * This does not reserve the place id.
 */
/** @internal Exported for the bounded PostgREST failure contract test. */
export async function loadProfilePlaceAssociation(
  supabase: NonNullable<ReturnType<typeof createAnonSupabaseClient>>,
  row: Record<string, unknown>
): Promise<{ holders?: PlaceHolder[]; enumeration?: HolderEnumeration }> {
  const google = resolveGoogleDataFromRow(row);
  const placeId = google?.place_id?.trim() || '';
  if (!placeId) return {};
  const columns =
    'id, name, usdot_number, fmcsa_legal_name, headquarters, website, google_data, verification_sources';
  try {
    const [fromSources, fromColumn] = await Promise.all([
      supabase
        .from('companies')
        .select(columns)
        .filter('verification_sources->google->>place_id', 'eq', placeId)
        .limit(PLACE_HOLDER_READ_LIMIT),
      supabase
        .from('companies')
        .select(columns)
        .filter('google_data->>place_id', 'eq', placeId)
        .limit(PLACE_HOLDER_READ_LIMIT),
    ]);
    if (fromSources.error || fromColumn.error) {
      captureStatementTimeout(
        [fromSources.error, fromColumn.error].find((error) => error?.code === '57014'),
        'companies'
      );
      return { holders: [], enumeration: 'failed' };
    }
    if (!Array.isArray(fromSources.data) || !Array.isArray(fromColumn.data)) {
      return { holders: [], enumeration: 'ambiguous' };
    }
    const capped =
      fromSources.data.length >= PLACE_HOLDER_READ_LIMIT ||
      fromColumn.data.length >= PLACE_HOLDER_READ_LIMIT;
    const seen = new Set<string>();
    const holders: PlaceHolder[] = [];
    const rows = [...fromSources.data, ...fromColumn.data] as unknown as Record<string, unknown>[];
    for (const raw of rows) {
      const holder = holderFromProfileRow(raw, placeId);
      if (!holder || seen.has(holder.companyId)) continue;
      seen.add(holder.companyId);
      holders.push(holder);
    }
    const selfId = typeof row.id === 'string' ? row.id : '';
    if (selfId && !seen.has(selfId)) {
      const self = holderFromProfileRow(row, placeId);
      if (self) holders.push(self);
    }
    return { holders, enumeration: capped ? 'incomplete' : 'complete' };
  } catch {
    return { holders: [], enumeration: 'failed' };
  }
}

const HOLDER_PLACE_ID_TOKEN = /^[A-Za-z0-9_-]+$/;
/** PostgREST's common response cap. A full page at this size is not complete. */
const HOLDER_RESPONSE_CAP = 1000;

/**
 * One co-holder read for place ids already chosen on a bounded page.
 * This is not the ranking query and it does not scan the company table.
 * A large place-id set, a failed read, or a capped read fails closed.
 */
export async function attributeDirectoryPageCompanies(companies: Company[]): Promise<Company[]> {
  const placeIds = [
    ...new Set(
      companies.flatMap((company) => {
        const placeId = company.googleData?.place_id?.trim() || '';
        if (!placeId || !company.googleData?.name?.trim()) return [];
        return [placeId];
      })
    ),
  ];
  if (placeIds.length === 0) return companies;
  if (
    directoryHolderLookupBound(placeIds.length) !== 'query' ||
    placeIds.some((placeId) => !HOLDER_PLACE_ID_TOKEN.test(placeId))
  ) {
    return attributeListedCompanies(companies, { holders: [], enumeration: 'incomplete' });
  }

  const supabase = createAnonSupabaseClient();
  if (!supabase) {
    return attributeListedCompanies(companies, { holders: [], enumeration: 'failed' });
  }

  const cap = placeIds.length * PLACE_HOLDER_READ_LIMIT;
  const limit = Math.min(cap, HOLDER_RESPONSE_CAP);
  const list = `(${placeIds.map((placeId) => `"${placeId}"`).join(',')})`;
  const columns =
    'id, name, usdot_number, fmcsa_legal_name, headquarters, website, google_data, verification_sources';
  try {
    const [fromSources, fromColumn] = await Promise.all([
      supabase
        .from('companies')
        .select(columns)
        .filter('verification_sources->google->>place_id', 'in', list)
        .limit(limit),
      supabase
        .from('companies')
        .select(columns)
        .filter('google_data->>place_id', 'in', list)
        .limit(limit),
    ]);
    if (fromSources.error || fromColumn.error) {
      captureStatementTimeout(
        [fromSources.error, fromColumn.error].find((error) => error?.code === '57014'),
        'companies'
      );
      logger.warn('directory.place_holders.fetch_failed', {
        code: fromSources.error?.code ?? fromColumn.error?.code,
        message: fromSources.error?.message ?? fromColumn.error?.message,
      });
      return attributeListedCompanies(companies, { holders: [], enumeration: 'failed' });
    }
    if (!Array.isArray(fromSources.data) || !Array.isArray(fromColumn.data)) {
      return attributeListedCompanies(companies, { holders: [], enumeration: 'ambiguous' });
    }
    if (fromSources.data.length >= limit || fromColumn.data.length >= limit) {
      return attributeListedCompanies(companies, { holders: [], enumeration: 'incomplete' });
    }
    const seen = new Set<string>();
    const holders: PlaceHolder[] = [];
    const rows = [...fromSources.data, ...fromColumn.data] as unknown as Record<string, unknown>[];
    for (const raw of rows) {
      const google = resolveGoogleDataFromRow(raw);
      const placeId = google?.place_id?.trim() || '';
      if (!placeId || !placeIds.includes(placeId)) continue;
      const holder = holderFromProfileRow(raw, placeId);
      if (!holder || seen.has(holder.companyId)) continue;
      seen.add(holder.companyId);
      holders.push(holder);
    }
    return attributeListedCompanies(companies, { holders, enumeration: 'complete' });
  } catch (error) {
    logger.warn('directory.place_holders.fetch_failed', {
      message: error instanceof Error ? error.message : String(error),
    });
    return attributeListedCompanies(companies, { holders: [], enumeration: 'failed' });
  }
}

async function mapProfileCompanyRow(
  supabase: NonNullable<ReturnType<typeof createAnonSupabaseClient>>,
  row: Record<string, unknown>
): Promise<Company> {
  const association = await loadProfilePlaceAssociation(supabase, row);
  return mapCompanyRow(row, {
    samePlaceHolders: association.holders,
    holderEnumeration: association.enumeration,
  });
}

/**
 * Direct DB lookup for a company profile — bypasses directory list cache.
 * Resolves by canonical slug, id alias, or USDOT (raw digits / dot-{n}).
 */
export async function getCompanyBySlugOrUsdotFromDb(
  slugOrAlias: string
): Promise<Company | undefined> {
  if (!isSupabaseConfigured()) return undefined;

  const input = slugOrAlias.trim();
  if (!input) return undefined;

  const supabase = createAnonSupabaseClient();
  if (!supabase) return undefined;

  // Cap total lookup time so city-hub SSG (many featured slugs) cannot stack timeouts.
  const overall = await withTimeout(
    resolveCompanyBySlugOrUsdotInner(supabase, input),
    COMPANIES_FETCH_TIMEOUT_MS,
    'slug-or-usdot-total'
  );
  return overall ?? undefined;
}

async function resolveCompanyBySlugOrUsdotInner(
  supabase: NonNullable<ReturnType<typeof createAnonSupabaseClient>>,
  input: string
): Promise<Company | undefined> {
  // Progressive projection so a missing `email` column never drops `phone`.
  const projections = companyListProjectionCandidates();

  let bySlugOrId: Record<string, unknown> | null = null;
  let slugError: { code?: string; message?: string } | null = null;

  for (let i = 0; i < projections.length; i++) {
    const cols = projections[i]!;
    const result = await supabase
      .from('companies')
      .select(cols)
      .or(`slug.eq.${input},id.eq.${input}`)
      .maybeSingle();
    captureStatementTimeout(result.error, 'companies');
    noteProjectionOutcome(cols, result.error);
    if (result.error && isSchemaColumnError(result.error)) {
      slugError = result.error;
      logger.warn('companies.profile_projection_retry', {
        projection: i,
        code: result.error.code,
        message: result.error.message,
      });
      continue;
    }
    bySlugOrId = result.data as Record<string, unknown> | null;
    slugError = result.error;
    break;
  }

  if (!slugError && bySlugOrId) {
    const mapped = await mapProfileCompanyRow(supabase, bySlugOrId as Record<string, unknown>);
    // Phase 2: collision suffixes (-2) → prefer canonical USDOT peer without numeric suffix
    return (await preferCanonicalUsdotPeer(supabase, mapped, projections)) ?? mapped;
  }

  if (slugError && isCompaniesTableUnavailableError(slugError.message, slugError.code)) {
    const viaRpc = await getDirectoryCompanyViaRpc(supabase, input);
    if (viaRpc) {
      return mapProfileCompanyRow(supabase, viaRpc);
    }
  }

  async function selectOne(
    apply: (cols: string) => PromiseLike<{
      data: unknown;
      error: { code?: string; message?: string } | null;
    }>
  ): Promise<Record<string, unknown> | null> {
    for (const cols of projections) {
      const result = await apply(cols);
      captureStatementTimeout(result.error, 'companies');
      noteProjectionOutcome(cols, result.error);
      if (result.error && isSchemaColumnError(result.error)) continue;
      if (!result.error && result.data) {
        return result.data as Record<string, unknown>;
      }
    }
    return null;
  }

  const usdot = parseUsdotFromSlugInput(input) ?? normalizeCompanyUsdot(input);
  if (usdot) {
    const byUsdot = await selectOne((cols) =>
      supabase.from('companies').select(cols).eq('usdot_number', usdot).maybeSingle()
    );
    if (byUsdot) return mapProfileCompanyRow(supabase, byUsdot);
  }

  const nameFromSlug = input.includes('-') ? input.replace(/-/g, ' ') : input;
  const byName = await selectOne((cols) =>
    supabase.from('companies').select(cols).ilike('name', nameFromSlug).limit(1).maybeSingle()
  );
  if (byName) return mapProfileCompanyRow(supabase, byName);

  const predictedSlug = buildCompanySlugBase({ name: nameFromSlug, usdot: null });
  if (predictedSlug && predictedSlug !== input) {
    const byPredicted = await selectOne((cols) =>
      supabase.from('companies').select(cols).eq('slug', predictedSlug).maybeSingle()
    );
    if (byPredicted) return mapProfileCompanyRow(supabase, byPredicted);
  }

  const collapsedSlug = slugifyCompanyName(nameFromSlug);
  if (collapsedSlug && collapsedSlug !== input && collapsedSlug !== predictedSlug) {
    const byCollapsed = await selectOne((cols) =>
      supabase.from('companies').select(cols).eq('slug', collapsedSlug).maybeSingle()
    );
    if (byCollapsed) return mapProfileCompanyRow(supabase, byCollapsed);
  }

  const viaRpc = await getDirectoryCompanyViaRpc(supabase, input);
  if (viaRpc) {
    return mapProfileCompanyRow(supabase, viaRpc);
  }

  return undefined;
}

/**
 * Phase 2: if this row has a USDOT and a sibling slug without -N suffix exists,
 * return the sibling so profile routes 301 to the canonical URL.
 */
async function preferCanonicalUsdotPeer(
  supabase: NonNullable<ReturnType<typeof createAnonSupabaseClient>>,
  company: Company,
  projections: string[]
): Promise<Company | undefined> {
  const usdot = normalizeCompanyUsdot(company.usdotNumber);
  if (!usdot) return undefined;
  if (!/-\d+$/.test(company.slug || '')) return undefined;

  for (const cols of projections) {
    const { data, error } = await supabase
      .from('companies')
      .select(cols)
      .eq('usdot_number', usdot)
      .limit(20);
    captureStatementTimeout(error, 'companies');
    if (error && isSchemaColumnError(error)) continue;
    if (error || !data?.length) return undefined;

    const peers = await Promise.all(
      (data as Record<string, unknown>[]).map((row) => mapProfileCompanyRow(supabase, row))
    );
    const preferred =
      peers.find((p) => p.slug && !/-\d+$/.test(p.slug)) ??
      peers.sort((a, b) => a.slug.length - b.slug.length)[0];
    if (preferred && preferred.slug && preferred.slug !== company.slug) {
      return preferred;
    }
    return undefined;
  }
  return undefined;
}

function usdotStorageVariants(digits: string): string[] {
  return [...new Set([digits, `DOT ${digits}`, `DOT-${digits}`, `USDOT ${digits}`])];
}

function mcStorageVariants(digits: string): string[] {
  return [...new Set([digits, `MC ${digits}`, `MC-${digits}`, `MC${digits}`])];
}

function carrierLookupKeys(parsed: ParsedCarrierNumber): string[] {
  const keys = new Set<string>([parsed.value]);
  if (parsed.type === 'DOT') {
    keys.add(`dot-${parsed.value}`);
  } else {
    keys.add(`mc-${parsed.value}`);
  }
  return [...keys];
}

function companyMatchesCarrier(parsed: ParsedCarrierNumber, company: Company): boolean {
  if (parsed.type === 'DOT') {
    const usdot = normalizeUsdot(company.usdotNumber);
    return Boolean(usdot) && usdot === parsed.value;
  }
  const mc = normalizeMc(company.mcNumber);
  return Boolean(mc) && mc === parsed.value;
}

async function queryCompanyByColumnVariants(
  supabase: NonNullable<ReturnType<typeof createAnonSupabaseClient>>,
  column: 'usdot_number' | 'mc_number',
  variants: string[]
): Promise<Company | undefined> {
  for (const variant of variants) {
    const { data, error } = await supabase
      .from('companies')
      .select('*')
      .eq(column, variant)
      .maybeSingle();

    captureStatementTimeout(error, 'companies');
    if (!error && data) {
      return mapCompanyRow(data as Record<string, unknown>);
    }
  }
  return undefined;
}

/**
 * Resolve a directory company from a USDOT/MC search — same strategies as profile pages.
 * Bypasses the directory list cache for accurate verify-dot duplicate detection.
 */
export async function getCompanyByCarrierFromDb(
  parsed: ParsedCarrierNumber,
  legalNameHint?: string
): Promise<Company | undefined> {
  if (!isSupabaseConfigured()) return undefined;

  const supabase = createAnonSupabaseClient();
  if (!supabase) return undefined;

  for (const key of carrierLookupKeys(parsed)) {
    const bySlugOrUsdot = await getCompanyBySlugOrUsdotFromDb(key);
    if (bySlugOrUsdot) return bySlugOrUsdot;
  }

  if (parsed.type === 'DOT') {
    const byUsdot = await queryCompanyByColumnVariants(
      supabase,
      'usdot_number',
      usdotStorageVariants(parsed.value)
    );
    if (byUsdot) return byUsdot;
  } else {
    const byMc = await queryCompanyByColumnVariants(
      supabase,
      'mc_number',
      mcStorageVariants(parsed.value)
    );
    if (byMc) return byMc;
  }

  const hint = legalNameHint?.trim();
  if (hint) {
    const slugGuess = slugifyCompanyName(hint);
    if (slugGuess) {
      const bySlugGuess = await getCompanyBySlugOrUsdotFromDb(slugGuess);
      if (bySlugGuess) return bySlugGuess;

      const predictedSlug = buildCompanySlugBase({ name: hint, usdot: parsed.type === 'DOT' ? parsed.value : null });
      if (predictedSlug && predictedSlug !== slugGuess) {
        const byPredicted = await getCompanyBySlugOrUsdotFromDb(predictedSlug);
        if (byPredicted) return byPredicted;
      }
    }

    const { data: byNameRows, error: nameError } = await supabase
      .from('companies')
      .select('*')
      .ilike('name', hint)
      .limit(5);

    captureStatementTimeout(nameError, 'companies');
    const nameRows = (byNameRows ?? []) as Record<string, unknown>[];
    if (!nameError && nameRows.length) {
      const exactName = nameRows.find(
        (row) => String(row.name ?? '').trim().toLowerCase() === hint.toLowerCase()
      );
      if (exactName) return mapCompanyRow(exactName);

      const fuzzy = nameRows.find((row) => {
        const company = mapCompanyRow(row);
        return companyMatchesCarrier(parsed, company);
      });
      if (fuzzy) return mapCompanyRow(fuzzy);
    }
  }

  return undefined;
}
