import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BBB_INGESTION_DISABLED,
  emptyBbbScrapeFields,
  preserveStoredBbbInScrape,
} from './bbb-ingestion';
import type { PublicScrapeData } from './types';

test('BBB ingestion stays disabled', () => {
  assert.equal(BBB_INGESTION_DISABLED, true);
});

test('preserveStoredBbbInScrape keeps stored BBB fields when Trustpilot updates', () => {
  const existing: PublicScrapeData = {
    confidence: 'public',
    bbb_rating: 'A+',
    bbb_review_count: 12,
    bbb_accredited: true,
    bbb_profile_url: 'https://www.bbb.org/profile/example',
    bbb_recent_reviews: [{ text: 'ok', author: 'Pat' }],
    trustpilot_rating: null,
    trustpilot_review_count: null,
    yelp_rating: null,
    yelp_review_count: null,
    sources: { bbb: { status: 'ok', method: 'bbb_api' } },
    last_scraped_at: '2026-01-01T00:00:00.000Z',
  };
  const incoming: PublicScrapeData = {
    confidence: 'public',
    ...emptyBbbScrapeFields(),
    trustpilot_rating: 4.6,
    trustpilot_review_count: 9,
    yelp_rating: null,
    yelp_review_count: null,
    sources: { bbb: { status: 'skipped', method: 'public_scrape' } },
    last_scraped_at: '2026-12-28T00:00:00.000Z',
  };

  const merged = preserveStoredBbbInScrape(existing, incoming);
  assert.equal(merged.bbb_rating, 'A+');
  assert.equal(merged.bbb_accredited, true);
  assert.equal(merged.bbb_profile_url, 'https://www.bbb.org/profile/example');
  assert.equal(merged.trustpilot_rating, 4.6);
  assert.equal(merged.sources.bbb?.method, 'bbb_api');
});

test('preserveStoredBbbInScrape passes incoming through when nothing is stored', () => {
  const incoming: PublicScrapeData = {
    confidence: 'public',
    ...emptyBbbScrapeFields(),
    trustpilot_rating: 4.1,
    trustpilot_review_count: 2,
    yelp_rating: null,
    yelp_review_count: null,
    sources: { trustpilot: { status: 'ok', method: 'public_scrape' } },
    last_scraped_at: '2026-12-28T00:00:00.000Z',
  };
  const merged = preserveStoredBbbInScrape(null, incoming);
  assert.equal(merged.bbb_rating, null);
  assert.equal(merged.trustpilot_rating, 4.1);
  assert.equal(merged.sources.trustpilot?.status, 'ok');
});
