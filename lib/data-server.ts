import 'server-only';

import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import {
  getCompaniesCached,
  getCompanyBySlugOrUsdotFromDb,
  getIndexableCompanySitemapEntries,
} from '@/lib/supabase/queries/companies';
import { getUnifiedDirectoryCompanies } from '@/lib/directory/unified-directory';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { resolveCompanyBySlug } from '@/lib/directory/resolve-company';
import { publicReviewsFromLegacyRead } from '@/lib/trust/seed-review-quarantine';
import { getCompanyBySlug as getSeedCompanyBySlug } from '@/data/seed-companies';
import {
  seedAutoTransportCompanies,
  getAutoTransportBySlug,
} from '@/data/seed-auto-transport';
import { portableContainerCompanies } from '@/data/portable-container-companies';
import { mergeEnrichmentOntoProfile } from '@/lib/directory/merge-directory';
import { applyAutoTransportGoogleEnrichment } from '@/lib/auto-transport/apply-google-enrichment';
import { isPubliclyDisplayableCompany } from '@/lib/trust/company-display-policy';
import { finalizeCompanyEnrichmentForDisplay } from '@/lib/verification/company-display-enrichment';
import { displayUsdotNumber } from '@/lib/trust/license-verification';
import { applyShopperBrand, resolveDirectOrShopperBrand } from '@/lib/companies/shopper-brand';
import { omitUnsourcedSeedFields } from '@/lib/companies/omit-unsourced-seed';
import { normalizeCompanyUsdot } from '@/lib/utils/company-slug';
import { isApiComparePublishable } from '@/lib/provider/api-publication';
import { isIdentityHeldCompany } from '@/lib/verification/identity-hold';
import type { Company, Review } from '@/types';

/** Server Component / Route Handler entry point — React cache() dedupes per request. */
export async function getAllCompanies(): Promise<Company[]> {
  const companies = await getCompaniesCached();
  return companies.filter(
    (company) => isApiComparePublishable(company) && !isIdentityHeldCompany(company)
  );
}
export { getIndexableCompanySitemapEntries };

/**
 * Prefer richer seed/catalog copy when DB is a thin enrichment stub, while keeping
 * live Google Places / BBB from Supabase on googleData + publicScrapeData.
 * Falls back to committed auto-transport Places JSON when DB has no displayable snapshot.
 */
/** Seed copy has no source. A live row keeps its own text and leaves the rest blank. */
function withoutSeedMarketing(company: Company, live: Company): Company {
  return {
    ...company,
    description: (live.description || '').trim(),
    shortDescription: (live.shortDescription || '').trim(),
    avgPricePerMove: live.avgPricePerMove || 0,
    priceRange: live.priceRange || '',
    yearsInBusiness: live.yearsInBusiness || 0,
    foundedYear: live.foundedYear || 0,
    reputationScore: 0,
    specialties: live.specialties ?? [],
    fmcsaLegalName: live.fmcsaLegalName || company.fmcsaLegalName,
  };
}
function pinCompanyIdentity(company: Company, requestedSlug: string, db?: Company): Company {
  const requested = (requestedSlug || '').trim();
  const preferredSlug =
    (db?.slug || '').trim() ||
    (company.slug || '').trim() ||
    requested;
  return {
    ...company,
    id: (db?.id || company.id || preferredSlug).trim(),
    slug: preferredSlug,
    usdotNumber:
      displayUsdotNumber(db?.usdotNumber || company.usdotNumber) ||
      (db?.usdotNumber || company.usdotNumber || '').trim(),
    mcNumber: (db?.mcNumber || company.mcNumber || '').trim(),
  };
}

async function attachStoredCensus(company: Company, requestedSlug: string): Promise<Company> {
  if (company.fmcsaRaw) return company;
  const dot = normalizeCompanyUsdot(company.usdotNumber);
  if (!dot) return company;
  const fromDb = await getCompanyBySlugOrUsdotFromDb(dot);
  if (!fromDb || (!fromDb.fmcsaRaw && fromDb.powerUnits == null)) return company;
  const merged = mergeEnrichmentOntoProfile(company, fromDb);
  const pinned = pinCompanyIdentity(
    {
      ...merged,
      fmcsaRaw: fromDb.fmcsaRaw ?? merged.fmcsaRaw ?? null,
      fmcsaComplaints: fromDb.fmcsaComplaintsRecorded === true ? fromDb.fmcsaComplaints : 0,
      fmcsaComplaintsRecorded: fromDb.fmcsaComplaintsRecorded === true,
      powerUnits: fromDb.powerUnits ?? merged.powerUnits ?? null,
      fmcsaLastChecked: fromDb.fmcsaLastChecked ?? merged.fmcsaLastChecked ?? null,
      // The live row's resolved authority, unknown included. The catalog side never fills it.
      authorityActive: fromDb.authorityActive ?? null,
      entityType: fromDb.entityType ?? merged.entityType,
      usdotNumber: fromDb.usdotNumber || merged.usdotNumber,
    },
    requestedSlug,
    fromDb
  );
  return withoutSeedMarketing(pinned, fromDb);
}

function mergeDbWithSeedCatalog(db: Company, slug: string): Company {
  const seed =
    getSeedCompanyBySlug(slug) ||
    getAutoTransportBySlug(slug) ||
    portableContainerCompanies.find((c) => c.slug === slug);
  if (!seed) {
    return finalizeCompanyEnrichmentForDisplay(
      applyAutoTransportGoogleEnrichment(pinCompanyIdentity(db, slug, db))
    );
  }
  // Seed is the editorial base (industry ratings, long description); DB carries Places/BBB.
  // Editorial numbers and copy with no source do not survive onto the live row.
  const merged = withoutSeedMarketing(mergeEnrichmentOntoProfile(seed, db), db);
  return finalizeCompanyEnrichmentForDisplay(
    applyAutoTransportGoogleEnrichment(pinCompanyIdentity(merged, slug, db))
  );
}

/** One DB read per key per request, shared by the profile lookup and its index decision. */
const loadPublishedRow = cache((key: string) => getCompanyBySlugOrUsdotFromDb(key));

/**
 * The published database record behind a profile, before any seed or snapshot catalog
 * fields are merged for display. Profile indexing reads this, the same basis as the profile
 * sitemap (MOVE-GOOGLE-SEO-RECOVERY-001). Brand slugs and aliases go through the released
 * #316 resolver with the same cached loader as getCompanyBySlugAsync; no second brand lookup.
 */
export const getPublishedProfileRecordAsync = cache(async function getPublishedProfileRecordAsync(
  slug: string
): Promise<Company | undefined> {
  const requested = (slug || '').trim();
  if (!requested) return undefined;
  return (await resolveDirectOrShopperBrand(requested, loadPublishedRow)) ?? undefined;
});

/**
 * Profile lookup: prefer single-row DB (or seed) resolution before materializing
 * the full directory — avoids loading every company on cold profile/metadata paths.
 * Always finalizes Google/BBB display enrichment so profile + compare stay consistent.
 */
export const getCompanyBySlugAsync = cache(async function getCompanyBySlugAsync(
  slug: string
): Promise<Company | undefined> {
  const requested = (slug || '').trim();
  if (!requested) return undefined;

  const fromDb = await resolveDirectOrShopperBrand(requested, loadPublishedRow);
  // Profile routes: serve any resolvable published row. Displayability is for directory chrome.
  if (fromDb) {
    const merged = mergeDbWithSeedCatalog(fromDb, requested);
    // Phase 2: if USDOT maps to a stronger canonical slug, prefer that identity for redirects.
    return preferCanonicalSlugIdentity(await attachStoredCensus(merged, requested), requested);
  }

  const companies = await getUnifiedDirectoryCompanies();
  const resolved = await resolveCompanyBySlug(requested, companies);
  if (!resolved) return undefined;
  return preferCanonicalSlugIdentity(
    await attachStoredCensus(
      finalizeCompanyEnrichmentForDisplay(pinCompanyIdentity(resolved, requested)),
      requested
    ),
    requested
  );
});

/** Identity pin after DB/seed merge — keep resolved slug for alias redirects. */
function preferCanonicalSlugIdentity(company: Company, _requestedSlug: string): Company {
  return omitUnsourcedSeedFields(applyShopperBrand(company));
}

export const getReviews = cache(async (companyId: string, limit = 12): Promise<Review[]> => {
  if (!isSupabaseConfigured()) return publicReviewsFromLegacyRead(false, true, null);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('reviews')
    .select('*')
    .eq('company_id', companyId)
    .order('date', { ascending: false })
    .limit(limit);
  return publicReviewsFromLegacyRead(true, Boolean(error), (data as Review[] | null) ?? null);
});

export const getAllReviewsForCompany = cache(async (companyId: string): Promise<Review[]> => {
  return getReviews(companyId, 500);
});

/**
 * The bundled seed states authority and out-of-service status with no FMCSA record behind them.
 * They stay unknown unless the live row supplies them (mergeEnrichmentOntoProfile).
 */
function withoutSeedAuthority(seed: Company): Company {
  return { ...seed, authorityActive: null, outOfService: null };
}

export const getAllAutoTransportCompanies = cache(async (): Promise<Company[]> => {
  const seeds = seedAutoTransportCompanies
    .filter(isPubliclyDisplayableCompany)
    .map(withoutSeedAuthority);
  if (!isSupabaseConfigured()) {
    return seeds.map(applyAutoTransportGoogleEnrichment);
  }

  // Overlay live Places/BBB enrichment from Supabase when present.
  const enriched = await Promise.all(
    seeds.map(async (seed) => {
      const fromDb = await getCompanyBySlugOrUsdotFromDb(seed.slug);
      if (!fromDb) return applyAutoTransportGoogleEnrichment(seed);
      return applyAutoTransportGoogleEnrichment(mergeEnrichmentOntoProfile(seed, fromDb));
    })
  );
  return enriched;
});

export async function getAutoTransportBySlugAsync(
  slug: string
): Promise<Company | undefined> {
  const found =
    seedAutoTransportCompanies.find((c) => c.slug === slug) || getAutoTransportBySlug(slug);
  if (!found || !isPubliclyDisplayableCompany(found)) return undefined;
  const seed = withoutSeedAuthority(found);

  const fromDb = await getCompanyBySlugOrUsdotFromDb(slug);
  if (!fromDb) return applyAutoTransportGoogleEnrichment(seed);
  return applyAutoTransportGoogleEnrichment(mergeEnrichmentOntoProfile(seed, fromDb));
}