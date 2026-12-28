import 'server-only';

import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { buildMoverLinks, type MoverLink } from '@/components/seo/mover-link-rules';
import { MOVER_LINK_COLUMNS, moverLinkRow } from '@/components/seo/mover-link-rows';
import { localStates } from '@/lib/local-movers/states';
import { logger } from '@/lib/logging/logger';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { getCompaniesCached, readCompaniesNarrow } from '@/lib/supabase/queries/companies';

/** Throws when the read fails or is empty, so neither is ever stored as the list. */
async function loadMoverLinks(): Promise<MoverLink[]> {
  if (!isSupabaseConfigured()) return buildMoverLinks(await getCompaniesCached());
  return buildMoverLinks(await readCompaniesNarrow(MOVER_LINK_COLUMNS, moverLinkRow));
}

/**
 * No `companies-directory` tag on purpose. A tag here would attach to every state and
 * county page, and publishing one company would then purge all of them.
 */
const loadMoverLinksCached = unstable_cache(loadMoverLinks, ['seo-mover-links-v3-narrow'], {
  revalidate: 3600,
});

const RETRY_AFTER_MS = 60_000;
let failedAt = 0;

/** Every listed mover, or null when the list could not be read. Never throws. */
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

/** Listed movers whose recorded headquarters is in this county. Null when the list is unread. */
export async function getMoversBasedInCounty(
  stateSlug: string,
  countySlug: string
): Promise<MoverLink[] | null> {
  const code = localStates.find((state) => state.slug === stateSlug)?.code;
  const links = await getMoverLinks();
  return links && links.filter((mover) => mover.state === code && mover.countySlug === countySlug);
}
