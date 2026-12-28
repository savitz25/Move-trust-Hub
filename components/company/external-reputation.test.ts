import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GoogleReviewsSection } from '../verification/google-reviews-section';
import { AttributedReviewsPanel } from '../reviews/attributed-reviews-panel';
import { BbbPublicDetail } from '../verification/bbb-public-detail';
import { ExternalReputationHeader } from './external-reputation-header';
import { hasGoogleReputationSnapshot } from '@/lib/verification/google-reputation-snapshot';
import { buildCompanyDirectorySchemaGraph } from '@/lib/seo/build-company-directory-schema';
import { seedCompanies } from '@/data/seed-companies';
import { seedReviews } from '@/data/seed-reviews';
import { isAttributableReview } from '@/lib/trust/verified-reviews';
import type { GooglePlacesData, PublicScrapeData } from '@/lib/verification/types';

// Match the repository's existing tsx render-test setup.
Object.assign(globalThis, { React });
const root = path.resolve(__dirname, '../..');
// Actual committed snapshot; test-only incomplete variants below never enter app data.
const snapshot: GooglePlacesData = JSON.parse(fs.readFileSync(
  path.join(root, 'data/auto-transport-google-enrichment.json'), 'utf8'
))['reliable-carriers'].google;
const reference = seedReviews.find(isAttributableReview)!;
const google = (data: GooglePlacesData | null | undefined) => renderToStaticMarkup(
  React.createElement(GoogleReviewsSection, { data, companyName: 'Reliable Carriers' })
);
const header = (data: GooglePlacesData | null | undefined, reviews = [] as typeof seedReviews) =>
  renderToStaticMarkup(React.createElement(ExternalReputationHeader, { googleData: data, reviews }));
const references = (initialReviews: typeof seedReviews) => renderToStaticMarkup(
  React.createElement(AttributedReviewsPanel, { companyId: reference.companyId, companyName: 'Company', initialReviews })
);

const incomplete: Array<[string, GooglePlacesData | null | undefined]> = [
  ['null', null], ['undefined', undefined],
  ['empty object', {} as GooglePlacesData],
  ...(['error', 'not_found', 'skipped'] as const).map((status): [string, GooglePlacesData] =>
    [status, { ...snapshot, status }]),
  ...([
    ['rating missing', { rating: null }], ['rating zero', { rating: 0 }],
    ['rating out of range', { rating: 6 }], ['rating NaN', { rating: NaN }],
    ['count missing', { review_count: null }], ['count zero', { review_count: 0 }],
    ['count negative', { review_count: -1 }], ['count fractional', { review_count: 1.5 }],
    ['count infinite', { review_count: Infinity }],
    ['source missing', { source: undefined }],
    ['date missing', { last_fetched: '' }], ['date invalid', { last_fetched: 'unknown' }],
    ['listing missing', { place_id: null, name: null, formatted_address: null }],
    ['listing whitespace', { place_id: ' ', name: ' ', formatted_address: ' ' }],
  ] as Array<[string, Partial<GooglePlacesData>]>).map(([name, partial]): [string, GooglePlacesData] =>
    [name, { ...snapshot, ...partial }]),
];

for (const [name, data] of incomplete) {
  test(`no stored Google rating card for ${name}`, () => {
    assert.equal(hasGoogleReputationSnapshot(data), false);
    assert.equal(header(data), '');
    const html = google(data);
    if (data?.place_id?.trim()) {
      assert.match(html, /See reviews on Google Maps/);
      assert.doesNotMatch(html, /Google rating \(external\)|Google listing fetched/);
    } else {
      assert.equal(html, '');
    }
  });
}

test('stored Google snapshot is replaced with a Maps link from the place ID', () => {
  const html = google(snapshot);
  assert.match(html, /See reviews on Google Maps/);
  assert.ok(html.includes(`query_place_id=${snapshot.place_id}`));
  assert.doesNotMatch(html, /Google rating \(external\)/);
  assert.doesNotMatch(html, /135 Google reviews/);
  assert.doesNotMatch(html, /Google listing fetched/);
  assert.doesNotMatch(html, /4\.8/);
  assert.doesNotMatch(html, /Search Google for|live Google|application\/ld\+json/);
  assert.equal(header(snapshot), '');
  assert.equal(google({ ...snapshot, place_id: null }), '');
});

test('legacy snapshot still needs a place ID for the Maps link', () => {
  const { status: _status, ...legacy } = snapshot;
  assert.match(google(legacy as GooglePlacesData), /See reviews on Google Maps/);
  assert.equal(google({ ...legacy, place_id: null } as GooglePlacesData), '');
});

test('empty or unattributable references render no section', () => {
  assert.equal(references([]), '');
  assert.equal(references([{ ...reference, verified: false }]), '');
  assert.equal(references([{ ...reference, source: 'Verified Customer' }]), '');
  assert.equal(header(null, [{ ...reference, verified: false }]), '');
});

test('withheld provenance does not render unverified Google cards or the Google section', () => {
  const provenance = {
    providerId: 'amerisafe',
    source: 'none' as const,
    sourceLabel: 'No verified rating source',
    scope: 'none' as const,
    scopeLabel: 'No applicable scope',
    observedAt: null,
    rating: null,
    reviewCount: null,
    placeId: null,
    placeName: null,
    applicable: false,
    withheldReason: 'Google listing does not match this business identity',
  };
  const reviews = seedReviews.filter((review) => review.companyId === 'amerisafe');
  const html = renderToStaticMarkup(
    React.createElement(AttributedReviewsPanel, {
      companyId: 'amerisafe',
      companyName: 'Amerisafe Van Lines',
      initialReviews: reviews,
      provenance,
    })
  );
  assert.equal(html.includes('5.0'), false);
  assert.equal(html.includes('on Google'), false);
  assert.equal(html.includes('Robert H.'), false);
  assert.equal(reviews.filter((review) => review.source === 'Google').length, 2);
  assert.equal(
    renderToStaticMarkup(
      React.createElement(GoogleReviewsSection, {
        data: snapshot,
        companyName: 'Amerisafe Van Lines',
        provenance,
      })
    ),
    ''
  );
  assert.equal(
    renderToStaticMarkup(
      React.createElement(ExternalReputationHeader, {
        googleData: snapshot,
        reviews,
        provenance,
      })
    ),
    ''
  );
});

test('stored Google reviewer cards stay hidden while the display switch is off', () => {
  const html = references([reference]);
  assert.equal(html, '');
  assert.equal(header(null, [reference]), '');
  assert.equal(google(null), '');
});

// Public fields from the stored movesafe-relocation record, read 2026-09-22.
const bbb: PublicScrapeData = {
  confidence: 'public', bbb_rating: 'B-', bbb_review_count: null, bbb_accredited: false,
  bbb_profile_url: 'https://www.bbb.org/us/fl/lake-worth/profile/moving-brokers/movesafe-relocation-0633-92032708',
  sources: { bbb: { status: 'ok', method: 'public_scrape' } },
  last_scraped_at: '2026-08-06T18:15:31.156Z',
  trustpilot_rating: null, trustpilot_review_count: null, yelp_rating: null, yelp_review_count: null,
};
test('scraped BBB figures stay hidden while the display switch is off', () => {
  const html = renderToStaticMarkup(React.createElement(BbbPublicDetail, { data: bbb }));
  assert.equal(html, '');
  assert.doesNotMatch(html, /B-/);
  assert.doesNotMatch(html, /application\/ld\+json/);
  assert.equal(google(null), '');
});

test('external evidence never becomes directory AggregateRating or Review schema', () => {
  const schema = buildCompanyDirectorySchemaGraph({ ...seedCompanies[0], googleData: snapshot, publicScrapeData: bbb });
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) return value.forEach(visit);
    const node = value as Record<string, unknown>;
    assert.ok(!('aggregateRating' in node) && !('review' in node));
    assert.ok(!['AggregateRating', 'Review'].includes(String(node['@type'])));
    Object.values(node).forEach(visit);
  };
  visit(schema);
});

test('both route families use the evidence-aware header and community remains separate', () => {
  const company = fs.readFileSync(path.join(root, 'app/(move)/companies/[slug]/page.tsx'), 'utf8');
  const auto = fs.readFileSync(path.join(root, 'app/(move)/auto-transport/[slug]/page.tsx'), 'utf8');
  assert.match(company, /<ExternalReputationHeader googleData=\{googlePlaces\} reviews=\{reviews\}/);
  assert.match(auto, /<ExternalReputationHeader googleData=\{company.googleData\}/);
  assert.match(company, /<AttributedReviewsPanel[\s\S]*?\/>\s*\{\/\*[^}]*\*\/\}\s*<LegacyCompanyUserReviews/);
  const communityRoute = fs.readFileSync(path.join(root, 'app/(move)/company/[slug]/page.tsx'), 'utf8');
  assert.doesNotMatch(communityRoute, /GoogleReviewsSection|ExternalReputationHeader|AttributedReviewsPanel/);
});

test('public profile code cannot describe stored external evidence as live', () => {
  const dirs = ['components/company', 'components/verification', 'components/reviews', 'components/trust',
    'app/(move)/companies', 'app/(move)/auto-transport', 'app/(move)/company'];
  for (const dir of dirs) {
    for (const rel of fs.readdirSync(path.join(root, dir), { recursive: true }) as string[]) {
      if (!/\.tsx?$/.test(rel) || /\.test\./.test(rel)) continue;
      const source = fs.readFileSync(path.join(root, dir, rel), 'utf8');
      assert.doesNotMatch(source, /live Google rating|live snapshot|live third.party/i, `${dir}/${rel}`);
    }
  }
});
