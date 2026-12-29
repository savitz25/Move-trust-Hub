import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReviewHighlights } from '@/components/trust/review-highlights';
import { publicReviewsFromLegacyRead } from '@/lib/trust/seed-review-quarantine';
import { formatAttributedReviewsLabel } from '@/lib/trust/site-stats';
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

test('default site description does not rank movers by reviews, pricing, or reputation', () => {
  const metadata = readFileSync('lib/seo/site-metadata.ts', 'utf8');
  const policy = readFileSync('lib/trust/review-display-policy.ts', 'utf8');
  assert.match(
    metadata,
    /Research moving companies using federal, state and local regulatory records\. Compare movers and use our free moving tools at Move Trust Hub\./
  );
  assert.doesNotMatch(metadata, /Compare FMCSA-licensed interstate movers/);
  assert.doesNotMatch(metadata, /trusted movers/);
  assert.doesNotMatch(metadata, /by reviews, pricing, and reputation/);
  assert.doesNotMatch(metadata, /trusted long-distance carrier research/);
  assert.doesNotMatch(policy, /shows third-party ratings only/);
  assert.doesNotMatch(policy, /named reviewers where available/);
  assert.match(policy, /does not show Google ratings, Google review counts, or BBB grades/);
});

test('site statistics do not show an attributed Google review count', () => {
  const zero = formatAttributedReviewsLabel(0);
  const nonzero = formatAttributedReviewsLabel(12);
  assert.equal(zero, 'Third-party review excerpts are not published on Move Trust Hub');
  assert.equal(nonzero, zero);
  assert.doesNotMatch(zero, /Google review|attributed/i);
});

test('public review headings and quote email do not claim attributed Google reviews', () => {
  const heading = readFileSync('components/reviews/reviews-section.tsx', 'utf8');
  const email = readFileSync('lib/emails/quote-confirmation.ts', 'utf8');
  const community = readFileSync('components/reviews/legacy-company-user-reviews.tsx', 'utf8');
  assert.doesNotMatch(heading, /Attributed Google Reviews/);
  assert.match(heading, /External review references/);
  assert.doesNotMatch(email, /Attributed Google Reviews/);
  assert.doesNotMatch(email, /trusted, licensed interstate movers/);
  assert.doesNotMatch(email, /research licensed carriers/);
  assert.match(email, /Community reviews are moderated/);
  assert.match(community, /Be the first to share your experience\. Our team reads every review before it appears\./);
  assert.match(community, /Moderated by Move Trust Hub/);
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
