import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finalizeCompanyEnrichmentForDisplay } from './company-display-enrichment';
import type { Company } from '@/types';
import type { GooglePlacesData, PublicScrapeData } from './types';

function company(partial: Partial<Company> = {}): Company {
  return {
    id: 'c1',
    slug: 'harbor-gate-movers',
    name: 'Harbor Gate Movers',
    legalName: 'Harbor Gate Movers',
    headquarters: 'Savannah, GA',
    usdotNumber: '1234567',
    mcNumber: '123456',
    overallRating: 4.8,
    reviewCount: 12,
    ...partial,
  } as Company;
}

test('finalize strips Google contact and review text while keeping place ID and rating identity', () => {
  const googleData: GooglePlacesData = {
    source: 'google_places_api',
    place_id: 'ChIJ123',
    name: 'Harbor Gate Movers',
    rating: 4.8,
    review_count: 41,
    formatted_address: '10 Dock Street, Savannah, GA 31401',
    website_url: 'https://maps.example',
    phone: '(912) 555-0100',
    review_snippets: [{ text: 'Great move', rating: 5, author: 'Alex' }],
    last_fetched: '2026-12-01T00:00:00.000Z',
    status: 'ok',
    raw_response: { rating: 4.8 },
  };
  const publicScrapeData: PublicScrapeData = {
    confidence: 'public',
    bbb_rating: 'A+',
    bbb_review_count: 9,
    bbb_accredited: true,
    bbb_details: {
      accreditation_status: 'Accredited',
      file_opened_date: '2010-01-01',
      accredited_since: '2010-01-01',
      profile_url: 'https://www.bbb.org/profile/example',
      review_snippets: [],
    },
    bbb_profile_url: 'https://www.bbb.org/profile/example',
    bbb_recent_reviews: [{ text: 'ok', author: 'Pat' }],
    trustpilot_rating: null,
    trustpilot_review_count: null,
    yelp_rating: null,
    yelp_review_count: null,
    sources: { bbb: { status: 'ok', method: 'public_scrape' } },
    last_scraped_at: '2026-12-01T00:00:00.000Z',
  };

  const finalized = finalizeCompanyEnrichmentForDisplay(
    company({ googleData, publicScrapeData })
  );
  assert.equal(finalized.googleData?.place_id, 'ChIJ123');
  assert.equal(finalized.googleData?.rating, 4.8);
  assert.equal(finalized.googleData?.review_count, 41);
  assert.equal(finalized.googleData?.formatted_address, null);
  assert.equal(finalized.googleData?.phone, null);
  assert.equal(finalized.googleData?.website_url, null);
  assert.deepEqual(finalized.googleData?.review_snippets, []);
  assert.equal(finalized.googleData?.raw_response, undefined);
  assert.equal(finalized.publicScrapeData?.bbb_rating, null);
  assert.equal(finalized.publicScrapeData?.bbb_accredited, null);
  assert.equal(finalized.publicScrapeData?.bbb_profile_url, null);
  assert.deepEqual(finalized.publicScrapeData?.bbb_recent_reviews, []);
});
