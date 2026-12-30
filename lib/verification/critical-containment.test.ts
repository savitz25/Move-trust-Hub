import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isApiComparePublishable } from '@/lib/provider/api-publication';
import { omitUnrecordedPublicComplaints } from '@/lib/provider/public-complaints';
import { stripPublicReputationScore } from '@/lib/directory/public-company-payload';
import {
  IDENTITY_HOLD_USDOTS,
  isContainedPublicCompany,
  isDirectoryListedCompany,
  isIdentityHeldCompany,
  isIdentityHeldUsdot,
} from '@/lib/verification/identity-hold';
import { PLAIN_REPUTATION_LISTING_SQL } from '@/lib/directory/listing-rank';
import { parseEstimatePasteText } from '@/lib/move-quote-check/paste-parse';
import { parseCarrierNumber } from '@/lib/verify-dot/schema';
import { enrichmentSnapshotSchema } from '@/lib/suggestions/enrichment-snapshot-schema';

test('identity hold matches the seven named USDOTs and ignores other numbers', () => {
  assert.deepEqual(
    [...IDENTITY_HOLD_USDOTS].sort(),
    ['173472', '2861433', '2972001', '4099070', '4431487', '716970', '72029']
  );
  assert.equal(IDENTITY_HOLD_USDOTS.length, 7);
  assert.equal(isIdentityHeldUsdot('USDOT 72029'), true);
  assert.equal(isIdentityHeldUsdot('0173472'), true);
  assert.equal(isIdentityHeldUsdot('USDOT 4099070'), true);
  assert.equal(isIdentityHeldUsdot('716970'), true);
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

test('directory, home, county, verify, share, and claims keep holds off the public page', () => {
  assert.equal(isContainedPublicCompany({ publicationState: null, usdotNumber: '111' }), false);
  assert.equal(isContainedPublicCompany({ publicationState: 'PUBLISHABLE', usdotNumber: '72029' }), false);
  assert.equal(isContainedPublicCompany({ publicationState: 'PUBLISHABLE', usdotNumber: '111' }), true);
  assert.equal(isDirectoryListedCompany({ publicationState: null, usdotNumber: '111' }), true);
  assert.equal(isDirectoryListedCompany({ publicationState: 'REVIEW_REQUIRED', usdotNumber: '111' }), false);
  assert.equal(isDirectoryListedCompany({ publicationState: null, usdotNumber: '0173472' }), false);

  for (const dot of ['72029', '2861433', '4099070', '2972001', '716970', '4431487', '173472']) {
    assert.match(PLAIN_REPUTATION_LISTING_SQL, new RegExp(dot));
  }
  assert.match(PLAIN_REPUTATION_LISTING_SQL, /publication_state IS NULL/);

  const directory = readFileSync('lib/directory/query-db-directory-page.ts', 'utf8');
  assert.equal(directory.includes(".rpc('directory_query_page')"), false);
  assert.ok(directory.indexOf('HELD_USDOT_OR') < directory.indexOf('.range('));
  const home = readFileSync('lib/home/resolve-route-from-zip.ts', 'utf8');
  const homeGate = readFileSync('lib/home/home-route-companies.ts', 'utf8');
  assert.equal(home.split('companiesForHomeRoute(await getUnifiedDirectoryCompanies())').length, 3);
  assert.match(homeGate, /prepareCompaniesForDirectoryClient\(companies\.filter\(isContainedPublicCompany\)\)/);
  const county = readFileSync('lib/local-movers/approved-county-movers.ts', 'utf8');
  assert.match(county, /isIdentityHeldUsdot\(mover\.usdotNumber\)/);
  assert.equal(county.includes("listingSource === 'directory'") , false);
  const lookup = readFileSync('lib/verify-dot/directory-lookup.ts', 'utf8');
  assert.match(lookup, /isContainedPublicCompany/);
  const share = readFileSync('app/(move)/companies/[slug]/share-og/route.tsx', 'utf8');
  assert.match(share, /isContainedPublicCompany/);
  const claim = readFileSync('lib/customer-integration/eligibility.ts', 'utf8');
  assert.match(claim, /isContainedPublicCompany/);
  const hub = readFileSync('lib/destinations/get-movers-for-market-async.ts', 'utf8');
  assert.match(hub, /isContainedPublicCompany/);
});

test('search responses are stripped, quote links keep MC, and missing complaints say Not available', () => {
  const search = readFileSync('actions/search-movers-directory.ts', 'utf8');
  const stripAt = search.indexOf('stripPublicReputationScore(');
  const omitAt = search.indexOf('omitUnrecordedPublicComplaints(');
  assert.ok(omitAt >= 0 && stripAt > omitAt);
  const quote = readFileSync('actions/move-quote-check-match.ts', 'utf8');
  assert.match(quote, /encodeURIComponent\(parsed\.display\)/);
  const pasted = parseEstimatePasteText('Household goods estimate for a local move. MC: 123456.');
  assert.ok(pasted.notices.includes('MC-123456'));
  const stats = readFileSync('components/company/company-profile-stats.tsx', 'utf8');
  assert.match(stats, /Not available/);
  const facts = readFileSync('components/company/company-facts-answer.tsx', 'utf8');
  assert.match(facts, /FMCSA complaints:/);
  assert.match(facts, /Not available/);
  const compare = readFileSync('components/compare/compare-client.tsx', 'utf8');
  assert.match(compare, /setSuccessfulLiveSlugs\(null\)/);
  assert.ok(compare.indexOf('dropOmittedSnapshots') < compare.indexOf('hydrateCompanies('));
});

test('both FMCSA writers pause before fetch, delete, or a run insert, and force does not bypass', () => {
  const single = readFileSync('lib/fmcsa/refresh/single-company.ts', 'utf8');
  const pauseAt = single.indexOf('fmcsaRefreshPause(');
  const deleteAt = single.indexOf(".from('companies').delete()");
  assert.ok(pauseAt > 0 && pauseAt < deleteAt);
  assert.equal(single.includes('pause.paused &&'), false);
  const runner = readFileSync('lib/fmcsa/refresh/runner.ts', 'utf8');
  const runnerPause = runner.indexOf('const pause = fmcsaRefreshPause(options.mode)');
  const loadAt = runner.indexOf('const guard = await loadRunningRows(supabase)');
  const overlapAt = runner.indexOf('if (active.length > 0)');
  assert.ok(runnerPause > 0 && loadAt > runnerPause && overlapAt > loadAt);
  assert.doesNotMatch(runner, /if\s*\(\s*pause\.paused\s*&&\s*!options\.force/);
  assert.doesNotMatch(runner, /if\s*\(\s*!options\.force\s*&&\s*active\.length/);
  assert.match(runner, /guardedCompanyFmcsaUpdate/);
  assert.match(runner, /abandoned_detected_by_guard/);
  assert.match(runner, /Refresh guard query failed; failing closed/);
  assert.match(runner, /time_budget_exhausted/);
  assert.match(runner, /invocation_cap_reached/);
  assert.match(runner, /notify_failed/);
  assert.match(runner, /lookupMethod === 'name_search'/);
  const pause = readFileSync('lib/fmcsa/refresh/pause.ts', 'utf8');
  assert.match(pause, /FMCSA_REFRESH_PAUSED = true/);
  assert.equal(pause.includes('process.env'), false);
  assert.match(pause, /MOVE-DATA-WRITE-INTEGRITY-002 writer fix pending/);
});

test('the manual FMCSA batch writer pauses before the admin client and a missing key check', () => {
  const batch = readFileSync('lib/fmcsa/refresh/batch-runner.ts', 'utf8');
  const fn = batch.slice(batch.indexOf('export async function runFmcsaBatchRefresh'));
  const pauseAt = fn.indexOf("fmcsaRefreshPause('full')");
  const configuredAt = fn.indexOf('isSupabaseAdminConfigured(');
  const keyAt = fn.indexOf('FMCSA_WEB_KEY');
  const adminAt = fn.indexOf('createAdminClient(');
  assert.ok(pauseAt >= 0 && configuredAt > pauseAt && keyAt > pauseAt && adminAt > pauseAt);
  assert.doesNotMatch(fn, /if\s*\(\s*pause\.paused\s*&&/);
  assert.match(fn, /Dry-run and force do not bypass it/);
  assert.match(fn, /errors: \[pause\.reason\]/);
});
