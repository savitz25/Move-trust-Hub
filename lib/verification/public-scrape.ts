import 'server-only';

import {
  bbbIngestionSkippedMeta,
  emptyBbbScrapeFields,
} from '@/lib/verification/bbb-ingestion';
import type {
  CompanyEnrichmentInput,
  PublicScrapeData,
} from '@/lib/verification/types';

const THIRD_PARTY_SCRAPE_DISABLED =
  'Yelp, Trustpilot, and BBB fetches are off. Stored records were not changed.';

/**
 * Shared Yelp, Trustpilot, and BBB scrape. It does not fetch.
 * Callers must not write this empty result over stored scrape rows.
 */
export async function fetchPublicScrapeData(
  input: CompanyEnrichmentInput
): Promise<PublicScrapeData> {
  void input;
  const skipped = {
    status: 'skipped' as const,
    method: 'public_scrape' as const,
    error: THIRD_PARTY_SCRAPE_DISABLED,
  };
  return {
    confidence: 'public',
    ...emptyBbbScrapeFields(),
    trustpilot_rating: null,
    trustpilot_review_count: null,
    yelp_rating: null,
    yelp_review_count: null,
    sources: {
      bbb: bbbIngestionSkippedMeta(),
      trustpilot: skipped,
      yelp: skipped,
    },
    last_scraped_at: new Date().toISOString(),
  };
}
