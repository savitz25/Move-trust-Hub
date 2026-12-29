import 'server-only';

import { fetchGooglePlacesData } from '@/lib/verification/google-places';
import { isGooglePlacesIngestionEnabled } from '@/lib/verification/third-party-content';
import { fetchPublicScrapeData } from '@/lib/verification/public-scrape';
import type { CompanyEnrichmentInput, CompanyEnrichmentResult } from '@/lib/verification/types';

/**
 * Run Google Places + public scrape enrichment in parallel.
 * FMCSA is handled separately in the suggestion flow (already implemented).
 */
export async function enrichCompanySources(
  input: CompanyEnrichmentInput
): Promise<CompanyEnrichmentResult> {
  const [google, publicScrape] = await Promise.all([
    isGooglePlacesIngestionEnabled()
      ? fetchGooglePlacesData(input)
      : Promise.resolve(null),
    fetchPublicScrapeData(input),
  ]);

  return {
    google: google && google.status !== 'skipped' ? google : null,
    publicScrape,
    fetchedAt: new Date().toISOString(),
  };
}