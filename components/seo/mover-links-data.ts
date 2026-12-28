import 'server-only';

import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { buildMoverLinks, type MoverLink } from '@/components/seo/mover-link-rules';
import { seedCompanies } from '@/data/seed-companies';
import { logger } from '@/lib/logging/logger';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { getCompaniesCached } from '@/lib/supabase/queries/companies';

const seedIds = new Set(seedCompanies.map((company) => company.id));

/** Throws instead of caching the seed list that a failed catalog read returns. */
async function loadMoverLinks(): Promise<MoverLink[]> {
  const companies = await getCompaniesCached();
  if (isSupabaseConfigured() && companies.every((company) => seedIds.has(company.id))) {
    throw new Error('company catalog unavailable');
  }
  return buildMoverLinks(companies);
}

/**
 * No `companies-directory` tag on purpose. A tag here would attach to every state and
 * county page, and publishing one company would then purge all of them.
 */
const loadMoverLinksCached = unstable_cache(loadMoverLinks, ['seo-mover-links-v2-audited'], {
  revalidate: 3600,
});

const RETRY_AFTER_MS = 60_000;
let failedAt = 0;

/** Every listed mover, or null when the catalog could not be read. Never throws. */
export const getMoverLinks = cache(async (): Promise<MoverLink[] | null> => {
  if (Date.now() - failedAt < RETRY_AFTER_MS) return null;
  try {
    return await loadMoverLinksCached();
  } catch (error) {
    failedAt = Date.now();
    logger.warn('seo.mover_links.unavailable', {
      message: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
});
