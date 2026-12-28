import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReviewHighlights } from '@/components/trust/review-highlights';
import { publicReviewsFromLegacyRead } from '@/lib/trust/seed-review-quarantine';
import { reviewHighlights, testimonials } from '@/lib/trust/trust-data';
import {
  buildCountyReviewBlock,
  countAttributableReviews,
  getAttributableReviewsForCompany,
  getHomepageAttributableReviews,
} from '@/lib/trust/verified-reviews';
import { fetchGooglePlacesData } from '@/lib/verification/google-places';
import { GOOGLE_PLACES_INGESTION_ENABLED } from '@/lib/verification/third-party-content';

Object.assign(globalThis, { React });

test('legacy review reads stay empty for success, failure, and missing configuration', () => {
  assert.equal(GOOGLE_PLACES_INGESTION_ENABLED, false);
  assert.deepEqual(publicReviewsFromLegacyRead(true, false, [{ id: 'row' } as never]), []);
  assert.deepEqual(publicReviewsFromLegacyRead(true, true, null), []);
  assert.deepEqual(publicReviewsFromLegacyRead(false, true, null), []);
});

test('seed review getters and county blocks do not publish unsupported reviews', () => {
  assert.equal(countAttributableReviews(), 0);
  assert.deepEqual(getHomepageAttributableReviews(4), []);
  assert.deepEqual(getAttributableReviewsForCompany('amerisafe', 3), []);
  assert.deepEqual(buildCountyReviewBlock([], 3).reviews, []);
  assert.equal(testimonials.length, 0);
  assert.equal(reviewHighlights.length, 0);
});

test('review highlights use a neutral empty state', () => {
  const html = renderToStaticMarkup(React.createElement(ReviewHighlights));
  assert.match(html, /Sample reviews are not shown/);
  assert.doesNotMatch(html, /Attributed Google|industry-reported/);
});

test('Places fetch does not call the network while ingestion is disabled', async () => {
  const original = globalThis.fetch;
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    throw new Error('network');
  }) as typeof fetch;
  const previous = process.env.GOOGLE_PLACES_API_KEY;
  process.env.GOOGLE_PLACES_API_KEY = 'fixture-key';
  try {
    const result = await fetchGooglePlacesData({
      legalName: 'Fixture Carrier',
      headquarters: 'Austin, TX',
    });
    assert.equal(called, false);
    assert.equal(result.status, 'skipped');
    assert.equal(result.rating, null);
    assert.equal(result.review_count, null);
  } finally {
    globalThis.fetch = original;
    if (previous === undefined) delete process.env.GOOGLE_PLACES_API_KEY;
    else process.env.GOOGLE_PLACES_API_KEY = previous;
  }
});
