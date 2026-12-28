import 'server-only';

import { unstable_cache } from 'next/cache';
import { activeDirectoryMovers } from '@/data/active-directory-movers';
import { COMPANIES_DIRECTORY_TAG } from '@/lib/directory/revalidate-company';
import {
  companyCountyLookupKeys,
  enrichDirectoryWithStaticCountyCoverage,
} from '@/lib/directory/enrich-static-county-coverage';
import { localMoverToCompany } from '@/lib/directory/local-mover-to-company';
import {
  getAssignmentCountiesByCompanyKey,
  mergeCoverageWithAssignments,
} from '@/lib/directory/load-assignment-counties';
import { mergeDirectoryCompanies } from '@/lib/directory/merge-directory';
import { isConsumerVisibleCompany } from '@/lib/provider/publication';
import { logger } from '@/lib/logging/logger';
import { getCompaniesCached, getCompaniesStrict } from '@/lib/supabase/queries/companies';
import { CompanyCatalogUnavailableError, seedDataEnabled } from '@/lib/companies/seed-data-mode';
import type { Company } from '@/types';

/**
 * Public movers directory for /companies.
 *
 * Merges live Supabase companies (interstate + local) with the active-directory
 * catalog snapshot. DB rows win on duplicate USDOT/slug so enrichment stays current.
 * Default browse is interstate-focused. Local/intrastate movers appear when the
 * user selects "Local Mover", filters by state/county, or enters a search term
 * (name/slug match) so newly added locals are discoverable in /companies.
 *
 * County coverage is aligned with /local-movers/[state]/[county] pages:
 * 1) DB destination assignments
 * 2) Curated static county catalog assignments (same source as county pages)
 * 3) Inject catalog movers that appear on county pages but are not in Supabase
 */
async function buildUnifiedDirectory(
  loadCompanies: () => Promise<Company[]>
): Promise<Company[]> {
  const [directoryCompanies, assignmentMap] = await Promise.all([
    loadCompanies(),
    getAssignmentCountiesByCompanyKey(),
  ]);

  // Snapshot is already filtered to FMCSA-active movers (see data/active-directory-movers.ts).
  const activeCatalogCompanies = Object.values(activeDirectoryMovers).map((mover) => {
    const company = localMoverToCompany(mover);
    return {
      ...company,
      authorityActive: true as const,
      outOfService: false,
      usdotStatus: 'ACTIVE' as const,
      isVerified: true,
      serviceScope: 'interstate' as const,
    };
  });

  const merged = mergeDirectoryCompanies(directoryCompanies, activeCatalogCompanies);

  const withDbAssignments = merged.map((company) => {
    let assigned = assignmentMap.get((company.slug || '').toLowerCase());
    if (!assigned?.length) {
      assigned = assignmentMap.get((company.id || '').toLowerCase());
    }
    // Also try directory- / bare aliases used in county assignment files
    if (!assigned?.length) {
      for (const key of companyCountyLookupKeys(company)) {
        const hit = assignmentMap.get(key);
        if (hit?.length) {
          assigned = hit;
          break;
        }
      }
    }
    if (!assigned?.length) return company;
    return {
      ...company,
      coverageCounties: mergeCoverageWithAssignments(company.coverageCounties, assigned),
    };
  });

  return enrichDirectoryWithStaticCountyCoverage(withDbAssignments).filter(
    isConsumerVisibleCompany
  );
}

// The live list throws when it cannot be read, so a seed-based directory is never stored here.
const getUnifiedDirectoryCompaniesCached = unstable_cache(
  () => buildUnifiedDirectory(getCompaniesStrict),
  // v26: a failed company read throws inside the cache instead of storing the seed list
  ['unified-movers-directory-v27-no-third-party'],
  { tags: [COMPANIES_DIRECTORY_TAG], revalidate: 300 }
);

/**
 * Cached directory listing for /companies and slug resolution. When the company read
 * fails this throws CompanyCatalogUnavailableError, and nothing is cached. Only with seed
 * data explicitly enabled (local development, tests) is a seed-based directory built,
 * for that request only.
 */
export async function getUnifiedDirectoryCompanies(): Promise<Company[]> {
  try {
    return await getUnifiedDirectoryCompaniesCached();
  } catch (err) {
    if (!seedDataEnabled()) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error('unified_directory.unavailable', { message });
      throw new CompanyCatalogUnavailableError(`unified directory unavailable: ${message}`);
    }
    return buildUnifiedDirectory(getCompaniesCached);
  }
}
