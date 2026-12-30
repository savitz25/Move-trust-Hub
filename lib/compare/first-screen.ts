import 'server-only';

import { unstable_cache } from 'next/cache';
import { seedCompanies } from '@/data/seed-companies';
import { COMPANIES_DIRECTORY_TAG } from '@/lib/directory/revalidate-company';
import { logger } from '@/lib/logging/logger';
import { seedDataEnabled } from '@/lib/companies/seed-data-mode';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { compareCompanyNames, readFirstCompaniesByName } from '@/lib/supabase/queries/companies';
import { isPubliclyDisplayableCompany } from '@/lib/trust/company-display-policy';
import { isApiComparePublishable } from '@/lib/provider/api-publication';
import { isIdentityHeldCompany } from '@/lib/verification/identity-hold';
import type { Company } from '@/types';

export const COMPARE_FIRST_SCREEN_SIZE = 12;
const RETRY_AFTER_MS = 60_000;

/** Companies the first screen may list. */
export function isCompareFirstScreenCompany(company: Company): boolean {
  return (
    isApiComparePublishable(company) &&
    !isIdentityHeldCompany(company) &&
    isPubliclyDisplayableCompany(company)
  );
}

/** Only the companies on the screen are stored, so the entry stays far below the 2 MB limit. */
const readFirstScreenCached = unstable_cache(
  () =>
    readFirstCompaniesByName({
      limit: COMPARE_FIRST_SCREEN_SIZE,
      keep: isCompareFirstScreenCompany,
    }),
  // google-compliance suffix misses entries stored under v6. The next integer
  // stays free for the database publication-boundary cache change.
  ['compare-first-screen-v7-publishable-identity-hold'],
  { tags: [COMPANIES_DIRECTORY_TAG], revalidate: 300 }
);

function seedFirstScreen(): Company[] {
  return seedCompanies
    .filter(isCompareFirstScreenCompany)
    .sort(compareCompanyNames)
    .slice(0, COMPARE_FIRST_SCREEN_SIZE);
}

let failedAt = 0;

/** The /compare discovery list, or 'unavailable' while the database cannot be read. */
export type CompareFirstScreen =
  | { status: 'ok'; companies: Company[] }
  | { status: 'unavailable' };

const UNAVAILABLE: CompareFirstScreen = { status: 'unavailable' };

/**
 * A to Z. Seed companies appear only when seed data is explicitly enabled (local
 * development, tests). A missing configuration or a failed read is 'unavailable': the page
 * says so, and sample companies are never shown as the live directory. Nothing is cached.
 */
export async function getCompareFirstScreen(): Promise<CompareFirstScreen> {
  if (seedDataEnabled()) return { status: 'ok', companies: seedFirstScreen() };
  if (!isSupabaseConfigured()) return UNAVAILABLE;
  // After a failure this instance waits a minute, so an outage does not add a read per request.
  if (Date.now() - failedAt < RETRY_AFTER_MS) return UNAVAILABLE;
  try {
    return { status: 'ok', companies: await readFirstScreenCached() };
  } catch (err) {
    failedAt = Date.now();
    logger.error('compare.first_screen.read_failed', {
      message: err instanceof Error ? err.message : String(err),
    });
    return UNAVAILABLE;
  }
}
