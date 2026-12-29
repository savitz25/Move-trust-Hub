import assert from 'node:assert/strict';
import test from 'node:test';
import { executeMoveRequest } from './execute';
import { planMoveRequest } from './plan';
import { journeyConsent } from './journey';
import { fixtureFetch, publishedIdentity } from './r1-fixtures';
import { CANONICAL_SUPABASE_URL } from '../supabase/canonical-project';
import { rewriteAskZipQuery } from '../geo/ask-locality';

function row(partial: Record<string, unknown>) {
  return {
    ...publishedIdentity,
    publication_state: 'INDEXABLE',
    ...partial,
  };
}

// 001E: current authority is the matched FMCSA record's active codes, not the stored flag.
const austinRows = [
  row({ id: 'austin-carrier', slug: 'austin-carrier', name: 'Austin Carrier Co', fmcsa_legal_name: 'Austin Carrier Co', headquarters: 'AUSTIN, TX', entity_type: 'CARRIER', usdot_number: '3858001', mc_number: '1408001', authority_active: true, fmcsa_raw: { dotNumber: 3858001, statusCode: 'A', allowedToOperate: 'Y', commonAuthorityStatus: 'A' } }),
  row({ id: 'austin-broker', slug: 'austin-broker', name: 'Austin Broker Co', fmcsa_legal_name: 'Austin Broker Co', headquarters: 'AUSTIN, TX', entity_type: 'BROKER', usdot_number: '3858002', mc_number: '1408002', authority_active: true, fmcsa_raw: { dotNumber: 3858002, statusCode: 'A', allowedToOperate: 'Y', brokerAuthorityStatus: 'A' } }),
  row({ id: 'austin-dual', slug: 'austin-dual', name: 'Austin Dual Co', fmcsa_legal_name: 'Austin Dual Co', headquarters: 'AUSTIN, TX', entity_type: 'CARRIER/BROKER', usdot_number: '3858003', mc_number: '1408003', authority_active: true, fmcsa_raw: { dotNumber: 3858003, statusCode: 'A', allowedToOperate: 'Y', commonAuthorityStatus: 'A', brokerAuthorityStatus: 'A' } }),
  row({ id: 'austin-unknown', slug: 'austin-unknown', name: 'Austin Unknown Co', fmcsa_legal_name: 'Austin Unknown Co', headquarters: 'AUSTIN, TX', entity_type: 'CARRIER', usdot_number: '3858004', mc_number: '1408004', authority_active: null }),
  row({
    id: 'austin-stale-current',
    slug: 'austin-stale-current',
    name: 'Austin Stale Current Co',
    fmcsa_legal_name: 'Austin Stale Current Co',
    headquarters: 'AUSTIN, TX',
    entity_type: 'CARRIER',
    usdot_number: '3858041',
    mc_number: '1408466',
    authority_active: true,
    fmcsa_raw: { dotNumber: 3858041, statusCode: 'I', allowedToOperate: 'N', legalName: 'Austin Stale Current Co' },
  }),
  row({ id: 'dallas-carrier', slug: 'dallas-carrier', name: 'Dallas Carrier Co', fmcsa_legal_name: 'Dallas Carrier Co', headquarters: 'DALLAS, TX', entity_type: 'CARRIER', usdot_number: '3858005', mc_number: '1408005', authority_active: true, fmcsa_raw: { dotNumber: 3858005, statusCode: 'A', allowedToOperate: 'Y', commonAuthorityStatus: 'A' } }),
];

async function withRecords<T>(run: () => Promise<T>, rows = austinRows) {
  const prior = { fetch: globalThis.fetch, url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY, anon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
  process.env.NEXT_PUBLIC_SUPABASE_URL = CANONICAL_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-only-noncredential';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'fixture-only';
  globalThis.fetch = fixtureFetch(rows).fetcher;
  try {
    return await run();
  } finally {
    globalThis.fetch = prior.fetch;
    if (prior.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prior.url;
    if (prior.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prior.key;
    if (prior.anon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prior.anon;
  }
}

test('carrier and broker city searches execute recorded Austin identities directly', async () => {
  await withRecords(async () => {
    const carriers = planMoveRequest({ q: 'carriers in Austin Texas' });
    assert.equal(carriers.query.mode, 'entity');
    assert.equal(carriers.query.role, 'carrier');
    assert.equal(carriers.query.directoryRequest?.geography?.city, 'Austin');
    assert.equal(carriers.query.directoryRequest?.role, 'Carrier');
    assert.doesNotMatch(JSON.stringify(carriers.interpretation), /UNSUPPORTED LOCALITY|cannot be applied/);

    const brokers = await executeMoveRequest({ q: 'brokers in Austin Texas' });
    assert.equal(brokers.parsed.query.role, 'broker');
    assert.deepEqual(brokers.results.map((item) => item.displayName).sort(), ['Austin Broker Co', 'Austin Dual Co']);
    assert.equal(brokers.pagination.total, 2);
    assert.doesNotMatch(JSON.stringify(brokers.results), /Dallas Carrier/);
    assert.match(brokers.results[0]!.whyMatched, /not a confirmed service area|not service-territory/i);

    const serving = planMoveRequest({ q: 'carriers serving Austin Texas' });
    assert.equal(serving.query.journey?.task, 'UNSUPPORTED_LOCALITY');
    assert.equal(serving.query.directoryRequest, undefined);
  });
});

test('current city and statewide carrier searches use resolved FMCSA evidence before counts and pages', async () => {
  await withRecords(async () => {
    const city = await executeMoveRequest({ q: 'current carriers in Austin Texas' });
    assert.equal(city.parsed.query.recordedCity, 'Austin');
    assert.equal(city.parsed.query.authorityCurrent, true);
    assert.deepEqual(city.results.map((item) => item.displayName).sort(), ['Austin Carrier Co', 'Austin Dual Co']);
    assert.equal(city.pagination.total, 2);
    assert.equal(city.counts[0]?.value, 2);
    assert.doesNotMatch(JSON.stringify(city.results), /Austin Stale Current|Austin Unknown|Dallas Carrier/);
    assert.match(JSON.stringify(city.parsed.interpretation), /Companies based in Austin, TX/);

    const unfiltered = await executeMoveRequest({ q: 'carriers in Austin Texas' });
    assert.ok(unfiltered.results.some((item) => item.displayName === 'Austin Unknown Co'));
    assert.equal(unfiltered.results.find((item) => item.displayName === 'Austin Unknown Co')?.fmcsaStatus, 'Authority status unknown');

    const q = 'current carriers in Austin Texas';
    const statewide = await executeMoveRequest({ q, research: 'recorded_state', consent: journeyConsent(q) });
    assert.equal(statewide.parsed.query.role, 'carrier');
    assert.equal(statewide.parsed.query.authorityCurrent, true);
    assert.equal(statewide.parsed.query.jurisdiction?.state, 'TX');
    assert.equal(statewide.parsed.query.recordedCity, undefined);
    assert.equal(statewide.pagination.total, 3);
    assert.equal(statewide.counts[0]?.value, 3);
    assert.ok(statewide.results.some((item) => item.displayName === 'Dallas Carrier Co'));
    assert.doesNotMatch(JSON.stringify(statewide.results), /Austin Stale Current|Austin Unknown/);
    assert.doesNotMatch(JSON.stringify(statewide.parsed.interpretation), /UNSUPPORTED LOCALITY/);
    assert.match(JSON.stringify(statewide.parsed.interpretation), /Texas recorded headquarters/);
  });
});

test('ZIP rewrite keeps carrier wording and conflicting filters still fail closed', () => {
  assert.equal(rewriteAskZipQuery('current carriers in 78701', '78701', 'Austin', 'TX'), 'current carriers in Austin, TX');
  const conflict = planMoveRequest({ q: 'current carriers in Austin Texas', authority: 'not_current' });
  assert.equal(conflict.query.mode, 'fail_closed');
  assert.match(conflict.query.failReason ?? '', /authority filter conflicts/);
});
