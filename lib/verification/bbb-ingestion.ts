import type { PublicScrapeData, PublicSourceMeta } from '@/lib/verification/types';

/**
 * MOVE-REMOVE-BBB-API-001
 *
 * Official BBB API calls and public BBB HTML scrapes are closed.
 * Stored companies.bbb_* columns, verification_sources.public_scrape BBB
 * fields, and bbb_refresh_runs rows stay in the database.
 */
export const BBB_INGESTION_DISABLED = true;

export const BBB_INGESTION_DISABLED_MESSAGE =
  'BBB API ingestion is disabled. Historical BBB records were not changed.';

export function bbbIngestionSkippedMeta(): PublicSourceMeta {
  return {
    status: 'skipped',
    method: 'public_scrape',
    error: BBB_INGESTION_DISABLED_MESSAGE,
  };
}

export function emptyBbbScrapeFields(): Pick<
  PublicScrapeData,
  | 'bbb_rating'
  | 'bbb_review_count'
  | 'bbb_accredited'
  | 'bbb_details'
  | 'bbb_accreditation_status'
  | 'bbb_file_opened'
  | 'bbb_accredited_since'
  | 'bbb_profile_url'
  | 'bbb_recent_reviews'
> {
  return {
    bbb_rating: null,
    bbb_review_count: null,
    bbb_accredited: null,
    bbb_details: null,
    bbb_accreditation_status: null,
    bbb_file_opened: null,
    bbb_accredited_since: null,
    bbb_profile_url: null,
    bbb_recent_reviews: [],
  };
}

/** Keep stored BBB blob fields when a later Trustpilot/Yelp scrape is saved. */
export function preserveStoredBbbInScrape(
  existing: PublicScrapeData | null | undefined,
  incoming: PublicScrapeData
): PublicScrapeData {
  if (!existing) return incoming;

  return {
    ...incoming,
    bbb_rating: existing.bbb_rating,
    bbb_review_count: existing.bbb_review_count,
    bbb_accredited: existing.bbb_accredited,
    bbb_details: existing.bbb_details,
    bbb_accreditation_status: existing.bbb_accreditation_status,
    bbb_file_opened: existing.bbb_file_opened,
    bbb_accredited_since: existing.bbb_accredited_since,
    bbb_profile_url: existing.bbb_profile_url,
    bbb_recent_reviews: existing.bbb_recent_reviews,
    sources: {
      ...incoming.sources,
      bbb: existing.sources?.bbb ?? incoming.sources?.bbb,
    },
  };
}
