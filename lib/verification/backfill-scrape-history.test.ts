import assert from 'node:assert/strict';
import test from 'node:test';
import { buildVerificationBackfillUpdate, type MoverCompanyRow } from '@/lib/verification/backfill-helpers';
import type { PublicScrapeData } from '@/lib/verification/types';

function scrape(partial: Partial<PublicScrapeData> = {}): PublicScrapeData {
  return {
    confidence: 'public',
    bbb_rating: null,
    bbb_review_count: null,
    bbb_accredited: null,
    trustpilot_rating: null,
    trustpilot_review_count: null,
    yelp_rating: null,
    yelp_review_count: null,
    sources: {
      bbb: { status: 'skipped', method: 'public_scrape' },
      trustpilot: { status: 'skipped', method: 'public_scrape' },
      yelp: { status: 'skipped', method: 'public_scrape' },
    },
    last_scraped_at: '2026-12-28T00:00:00.000Z',
    ...partial,
  };
}

function row(stored: PublicScrapeData): MoverCompanyRow {
  return {
    id: 'co-1',
    slug: 'harbor',
    name: 'Harbor Movers',
    headquarters: 'Savannah, GA',
    verification_sources: { public_scrape: stored },
    verification_last_synced_at: '2026-01-01T00:00:00.000Z',
    overall_rating: 4.4,
    review_count: 20,
  };
}

const stored = scrape({
  bbb_rating: 'A',
  bbb_accredited: true,
  trustpilot_rating: 4.6,
  trustpilot_review_count: 18,
  yelp_rating: 3.1,
  yelp_review_count: 9,
  sources: {
    bbb: { status: 'ok', method: 'public_scrape' },
    trustpilot: { status: 'ok', method: 'public_scrape' },
    yelp: { status: 'ok', method: 'public_scrape' },
  },
  last_scraped_at: '2026-01-01T00:00:00.000Z',
});

test('an empty scrape result is not written over stored third-party history', () => {
  const planned = buildVerificationBackfillUpdate(
    row(stored),
    { google: null, publicScrape: scrape(), fetchedAt: '2026-12-28T00:00:00.000Z' },
    false,
    true
  );
  assert.equal(planned.updates, null);
  assert.equal(planned.review, null);
});

test('a later scrape keeps stored Trustpilot, Yelp, and BBB when the new result is empty there', () => {
  const incoming = scrape({
    yelp_rating: 4,
    yelp_review_count: 2,
    sources: {
      bbb: { status: 'skipped', method: 'public_scrape' },
      trustpilot: { status: 'skipped', method: 'public_scrape' },
      yelp: { status: 'ok', method: 'public_scrape' },
    },
  });
  const planned = buildVerificationBackfillUpdate(
    row(stored),
    { google: null, publicScrape: incoming, fetchedAt: '2026-12-28T00:00:00.000Z' },
    false,
    true
  );
  const next = planned.updates?.verification_sources as { public_scrape?: PublicScrapeData };
  assert.equal(next.public_scrape?.bbb_rating, 'A');
  assert.equal(next.public_scrape?.bbb_accredited, true);
  assert.equal(next.public_scrape?.trustpilot_rating, 4.6);
  assert.equal(next.public_scrape?.trustpilot_review_count, 18);
  assert.equal(next.public_scrape?.yelp_rating, 4);
  assert.equal(next.public_scrape?.sources.trustpilot?.status, 'ok');
  assert.equal(next.public_scrape?.sources.bbb?.status, 'ok');
  assert.equal(next.public_scrape?.sources.yelp?.status, 'ok');
  assert.equal('bbb_rating' in (planned.updates ?? {}), false);
  assert.equal('overall_rating' in (planned.updates ?? {}), false);
});
