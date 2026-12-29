import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isApiComparePublishable } from '@/lib/provider/api-publication';
import { omitUnrecordedPublicComplaints } from '@/lib/provider/public-complaints';
import { stripPublicReputationScore } from '@/lib/directory/public-company-payload';
import {
  IDENTITY_HOLD_USDOTS,
  isIdentityHeldCompany,
  isIdentityHeldUsdot,
} from '@/lib/verification/identity-hold';
import { parseCarrierNumber } from '@/lib/verify-dot/schema';
import { enrichmentSnapshotSchema } from '@/lib/suggestions/enrichment-snapshot-schema';

test('identity hold matches the five named USDOTs and ignores other numbers', () => {
  assert.deepEqual([...IDENTITY_HOLD_USDOTS], ['72029', '173472', '4431487', '2972001', '2861433']);
  assert.equal(isIdentityHeldUsdot('USDOT 72029'), true);
  assert.equal(isIdentityHeldUsdot('0173472'), true);
  assert.equal(isIdentityHeldCompany({ usdotNumber: '4431487' }), true);
  assert.equal(isIdentityHeldUsdot('76235'), false);
  assert.equal(isIdentityHeldUsdot(''), false);
});

test('API and Compare publishable states reject a missing state', () => {
  assert.equal(isApiComparePublishable({ publicationState: 'PUBLISHABLE' }), true);
  assert.equal(isApiComparePublishable({ publicationState: 'INDEXABLE' }), true);
  assert.equal(isApiComparePublishable({ publicationState: 'VERIFIED' }), true);
  assert.equal(isApiComparePublishable({ publicationState: null }), false);
  assert.equal(isApiComparePublishable({}), false);
  assert.equal(isApiComparePublishable({ publicationState: 'INGESTED' }), false);
  assert.equal(isApiComparePublishable({ publicationState: 'REVIEW_REQUIRED' }), false);
});

test('every company list fallback keeps publication_state', () => {
  const source = readFileSync('lib/supabase/queries/companies.ts', 'utf8');
  const block = source.slice(
    source.indexOf('const COMPANY_LIST_PROJECTIONS'),
    source.indexOf('const COMPANY_LIST_CORE_COLUMNS')
  );
  const lines = block.split('\n').filter((line) => line.includes('COMPANY_LIST_BASE_COLUMNS') || line.includes('publication_state'));
  assert.ok(lines.length >= 10);
  for (const line of lines) {
    if (!line.includes('`')) continue;
    assert.match(line, /publication_state|COMPANY_PUBLICATION_COLUMNS/);
  }
});

test('carrier parser keeps the MC prefix and accepts colon and hash forms', () => {
  for (const input of ['MC 123', 'MC-123', 'MC: 123', 'MC#123', 'MC:123']) {
    const parsed = parseCarrierNumber(input);
    assert.equal(parsed?.type, 'MC');
    assert.equal(parsed?.value, '123');
    assert.equal(parsed?.display, 'MC-123');
  }
  assert.equal(parseCarrierNumber('72029')?.type, 'DOT');
  assert.equal(parseCarrierNumber('USDOT 72029')?.value, '72029');
});

test('public company JSON omits an unrecorded complaint count and publicationState', () => {
  const stripped = stripPublicReputationScore({
    publicationState: 'PUBLISHABLE',
    reputationScore: 40,
    fmcsaComplaints: 0,
    fmcsaComplaintsRecorded: false,
    complaintsLast12m: 0,
    complaintsLast36m: 0,
  });
  assert.equal('publicationState' in stripped, false);
  const omitted = omitUnrecordedPublicComplaints(stripped);
  assert.equal(JSON.stringify(omitted).includes('"fmcsaComplaints"'), false);
  assert.equal(JSON.stringify(omitted).includes('"complaintsLast12m"'), false);
  const recorded = omitUnrecordedPublicComplaints(
    stripPublicReputationScore({
      reputationScore: 40,
      fmcsaComplaints: 0,
      fmcsaComplaintsRecorded: true,
    })
  );
  assert.equal(recorded.fmcsaComplaints, 0);
});

test('company and compare APIs filter before strip and paging', () => {
  const companies = readFileSync('app/api/companies/route.ts', 'utf8');
  const filterAt = companies.indexOf('all.filter(');
  const sliceAt = companies.indexOf('ordered.slice(');
  const stripAt = companies.indexOf('stripPublicReputationScore(');
  assert.ok(filterAt >= 0 && filterAt < sliceAt && sliceAt < stripAt);
  assert.match(companies, /total: publishable\.length/);
  const compare = readFileSync('app/api/compare/companies/route.ts', 'utf8');
  assert.ok(compare.indexOf('!isApiComparePublishable(company)') < compare.indexOf('stripPublicReputationScore('));
  assert.equal(compare.includes('isAnonymousPublicProfileAllowed'), false);
  const ask = readFileSync('lib/move-ask/execute.ts', 'utf8');
  assert.equal(ask.includes('Stored complaint observations'), false);
  assert.match(ask, /FMCSA complaints: Not available\./);
});

test('shared scrape does not fetch and browser snapshots drop third-party fields', () => {
  const source = readFileSync('lib/verification/public-scrape.ts', 'utf8');
  assert.equal(source.includes('fetch('), false);
  assert.equal(source.includes('trustpilot.com'), false);
  assert.equal(source.includes('yelp.com'), false);

  const parsed = enrichmentSnapshotSchema.parse({
    google: {
      source: 'google_places_api',
      last_fetched: '2026-12-24T00:00:00.000Z',
      status: 'ok',
      rating: 4.2,
    },
    publicScrape: {
      confidence: 'public',
      last_scraped_at: '2026-12-24T00:00:00.000Z',
      yelp_rating: 5,
    },
  });
  assert.equal(parsed?.google, null);
  assert.equal(parsed?.publicScrape, null);
});

test('portal sync, admin refresh, and contact scripts cannot copy third-party content', () => {
  const portal = readFileSync('lib/portal/reputation-sync.ts', 'utf8');
  const pauseAt = portal.indexOf('fmcsaRefreshPause(');
  const writerAt = portal.indexOf('refreshSingleCompanyFmcsa(');
  assert.ok(pauseAt >= 0 && pauseAt < writerAt);
  assert.equal(portal.includes('{ force: true }'), false);
  assert.equal(portal.includes('force: true'), false);

  const google = readFileSync('actions/admin-refresh-company.ts', 'utf8');
  assert.equal(google.includes('fetchGooglePlacesData'), false);
  const verification = readFileSync('actions/refresh-company-verification.ts', 'utf8');
  assert.equal(verification.includes('enrichCompanySources'), false);
  assert.equal(verification.includes('.update('), false);

  const repair = readFileSync('scripts/repair-company-enrichment.ts', 'utf8');
  assert.match(repair, /does not write/);
  assert.equal(repair.includes('applyPublishedEnrichment'), false);
  const contact = readFileSync('scripts/backfill-company-contact-core.ts', 'utf8');
  assert.match(contact, /googlePhone: null/);
  const fmcsa = readFileSync('scripts/backfill-active-fmcsa-contact.mjs', 'utf8');
  assert.match(fmcsa, /function phoneFromGoogle\(google\) \{\s*void google;\s*return null;/);
  const phones = readFileSync('scripts/sync-phones-from-sources.ts', 'utf8');
  assert.equal(phones.includes('phoneFromGoogleData'), false);

  const journey = readFileSync('lib/ux/journey.ts', 'utf8');
  assert.equal(journey.includes('complaint ratios'), false);
  const carrier = readFileSync('lib/supabase/queries/companies.ts', 'utf8');
  assert.equal(carrier.includes("ilike('name'"), false);
});
