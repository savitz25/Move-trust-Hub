/**
 * MOVE-SEO-RELIABILITY-001C: the bundled active-directory snapshot, the Places website
 * fallback, and the unified directory cache, with stored Google and scraped BBB content
 * off (#309). Key-level payload checks live in stored-third-party-payload.test.ts.
 *
 * Every value planted below is unusual (rating 4.37, 7319 reviews, the injected URL),
 * so a leak shows up in the serialized JSON whatever field carries it.
 */
import assert from 'node:assert/strict';
import Module from 'node:module';
import { afterEach, beforeEach, describe, it } from 'node:test';

type Loader = { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
type Row = Record<string, unknown>;
type Reply = { data: Row[] | null; error: { code: string; message: string } | null };

const loader = Module as unknown as Loader;
const original = loader._load;
const env = { ...process.env };
const TARGETS = [
  '../supabase/queries/companies',
  './unified-directory',
];

const INJECTED_SITE = 'https://injected-places-site.example';
const PLACE_ID = 'ChIJ-redaction-test';
const GOOGLE_RATING = 4.37;
const GOOGLE_REVIEWS = 7319;

let stored: { key: string; value: unknown }[] = [];
let reply: (columns: string) => Reply;

function fakeUnstableCache(fn: () => Promise<unknown>, keys: string[]) {
  return async () => {
    const value = await fn();
    stored.push({ key: keys[0]!, value });
    return value;
  };
}

function fakeClient() {
  return {
    from: () => ({
      select(columns: string) {
        const query = {
          order: () => query,
          range: async () => reply(columns),
          in: async () => reply(columns),
        };
        return query;
      },
    }),
  };
}

function load<T>(path: string): T {
  for (const target of TARGETS) delete require.cache[require.resolve(target)];
  return require(path) as T;
}

const google = {
  source: 'google_places_api',
  place_id: PLACE_ID,
  name: 'Redaction Test Movers',
  rating: GOOGLE_RATING,
  review_count: GOOGLE_REVIEWS,
  formatted_address: '99 Places Street, Austin, TX 78701',
  website_url: INJECTED_SITE,
  phone: '(512) 555-0199',
  review_snippets: [{ text: 'Planted review text', rating: 5, author: 'Planted Author' }],
  last_fetched: '2026-12-01T00:00:00.000Z',
  status: 'ok',
};

const scrape = {
  confidence: 'public',
  sources: { bbb: { status: 'ok', method: 'public_scrape', url: 'https://www.bbb.org/x' } },
  bbb_rating: 'A+',
  bbb_accredited: true,
  bbb_review_count: 812,
  bbb_profile_url: 'https://www.bbb.org/x',
  last_scraped_at: '2026-12-01T00:00:00.000Z',
};

/** A live row whose own website is empty and whose Google snapshot carries everything. */
const liveRow = (extra: Row = {}): Row => ({
  id: 'redaction-test-movers',
  slug: 'redaction-test-movers',
  name: 'Redaction Test Movers',
  usdot_number: '2247505',
  mc_number: '',
  headquarters: 'Austin, TX',
  website: null,
  overall_rating: GOOGLE_RATING,
  review_count: GOOGLE_REVIEWS,
  bbb_rating: 'A+',
  bbb_accredited: true,
  authority_active: true,
  fmcsa_last_checked: '2026-12-01T00:00:00Z',
  is_verified: true,
  google_data: google,
  verification_sources: { google },
  public_scrape_data: scrape,
  ...extra,
});

function assertNoWithheldValues(value: unknown, label: string) {
  const json = JSON.stringify(value);
  assert.doesNotMatch(json, /4\.37/, `${label}: Google rating`);
  assert.doesNotMatch(json, /7319/, `${label}: Google review count`);
  assert.doesNotMatch(json, /injected-places-site/, `${label}: Google website`);
  assert.doesNotMatch(json, /Planted review text|Planted Author/, `${label}: review text`);
  assert.doesNotMatch(json, /555-0199|99 Places Street/, `${label}: Google contact`);
  assert.doesNotMatch(json, /"bbb_rating":"A\+"|"bbbRating":"A\+"|"bbbAccredited":true/, `${label}: BBB grade`);
  assert.doesNotMatch(json, /"bbb_review_count":812/, `${label}: BBB review count`);
}

beforeEach(() => {
  stored = [];
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
  delete process.env.MOVE_ENABLE_SEED_DATA;
  loader._load = function (request, parent, isMain) {
    if (request === 'next/cache') return { unstable_cache: fakeUnstableCache, revalidateTag() {}, revalidatePath() {} };
    if (request === '@supabase/supabase-js') return { createClient: fakeClient };
    return original.call(this, request, parent, isMain);
  };
});

afterEach(() => {
  loader._load = original;
  process.env = { ...env };
});

type Queries = typeof import('../supabase/queries/companies');
type Payload = typeof import('./directory-client-payload');
type Unified = typeof import('./unified-directory');
type Snapshot = typeof import('./active-directory-snapshot');

describe('#309 switches stay off', () => {
  it('stored Google content and scraped BBB content are both off', async () => {
    const content = await import('../verification/third-party-content');
    assert.equal(content.SHOW_STORED_GOOGLE_PLACES_CONTENT, false);
    assert.equal(content.SHOW_SCRAPED_BBB_CONTENT, false);
  });
});

describe('Google website', () => {
  it('an injected Places website is not used as the company website', () => {
    const { mapCompanyRow } = load<Queries>('../supabase/queries/companies');
    const company = mapCompanyRow(liveRow());
    assert.equal(company.website, '');
    assert.doesNotMatch(JSON.stringify(company), /injected-places-site/);
  });

  it('the directory DTO built from that row has no Places website either', () => {
    const { mapCompanyRow } = load<Queries>('../supabase/queries/companies');
    const { prepareCompaniesForDirectoryClient } = require('./directory-client-payload') as Payload;
    assertNoWithheldValues(prepareCompaniesForDirectoryClient([mapCompanyRow(liveRow())]), 'directory DTO');
  });

  it('a stored website column is withheld because it has no source', () => {
    // companies.website can be a Places copy. There is no source column, so the
    // public map does not treat a stored URL as an independently sourced site.
    const { mapCompanyRow } = load<Queries>('../supabase/queries/companies');
    const company = mapCompanyRow(liveRow({ website: 'https://www.redaction-test-movers.example' }));
    assert.equal(company.website, '');
    assert.doesNotMatch(JSON.stringify(company), /redaction-test-movers\.example/);
    assert.doesNotMatch(JSON.stringify(company), /injected-places-site/);
  });
});

const failed: Reply = { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } };

describe('bundled active directory snapshot', () => {
  it('a snapshot record publishes no rating, BBB grade, complaints, shipments or authority claim', async () => {
    const { activeDirectoryMovers } = await import('@/data/active-directory-movers');
    const { snapshotMoverToDirectoryCompany } = require('./active-directory-snapshot') as Snapshot;
    const records = Object.values(activeDirectoryMovers);
    assert.ok(records.length > 400);
    for (const mover of records) {
      const company = snapshotMoverToDirectoryCompany(mover);
      assert.equal(company.overallRating, 0, mover.id);
      assert.equal(company.reviewCount, null, mover.id);
      assert.equal(company.bbbRating, 'NR', mover.id);
      assert.equal(company.bbbAccredited, false, mover.id);
      assert.equal(company.fmcsaShipments, null, mover.id);
      assert.equal(company.fmcsaComplaintsRecorded, false, mover.id);
      assert.equal(company.authorityActive, null, mover.id);
      assert.equal(company.usdotStatus, null, mover.id);
      assert.equal(company.isVerified, false, mover.id);
      assert.doesNotMatch(company.headquarters, /^\s*\d/, `${mover.id}: street fragment as city`);
      assert.equal(company.outOfService, null, mover.id);
      assert.equal(company.serviceScope, null, `${mover.id}: interstate from a listed number`);
      // The listing itself is kept.
      assert.equal(company.name, mover.name);
      assert.ok(company.slug);
    }
  });

  it('a good read merges live identity over the snapshot and caches no snapshot values', async () => {
    // 1-800-PACK-RAT is in the snapshot (USDOT 1534531, 4.4 stars, 2880 reviews, BBB A+).
    reply = (columns) =>
      columns.includes('company_slug')
        ? { data: [], error: null }
        : {
            data: [
              liveRow({
                id: 'live-pack-rat',
                slug: '1-800-pack-rat',
                name: '1-800-PACK-RAT',
                usdot_number: '1534531',
                fmcsa_safety_rating: 'S',
                // 001E: authority comes from the live row's own FMCSA record, not its flag.
                fmcsa_raw: {
                  dotNumber: '1534531',
                  statusCode: 'A',
                  allowedToOperate: 'Y',
                  commonAuthorityStatus: 'A',
                },
              }),
            ],
            error: null,
          };
    const { getUnifiedDirectoryCompanies } = load<Unified>('./unified-directory');
    const companies = await getUnifiedDirectoryCompanies();
    const packRat = companies.filter((company) => company.usdotNumber === '1534531');
    assert.equal(packRat.length, 1, 'one merged record');
    assert.equal(packRat[0]!.id, 'live-pack-rat');
    assert.equal(packRat[0]!.isVerified, true, 'the live verified flag wins');
    assert.equal(packRat[0]!.authorityActive, true);
    assert.equal(packRat[0]!.headquarters, 'Austin, TX', 'the live headquarters wins');
    assert.equal(packRat[0]!.reviewCount, null);
    assert.doesNotMatch(JSON.stringify(packRat), /2880|"overallRating":4\.4/);

    // A snapshot-only record with no USDOT stays listed, without claims.
    const zoom = companies.find((company) => company.slug === 'zoom-movers');
    assert.ok(zoom, 'state-only snapshot listing is kept');
    assert.equal(zoom.isVerified, false);
    assert.equal(zoom.authorityActive, null);
    assert.equal(zoom.serviceScope, null);
    assert.equal(zoom.reviewCount, null);
    assert.equal(zoom.headquarters, '');

    const entry = stored.find((item) => item.key === 'unified-movers-directory-v31-authority-contract-google-compliance');
    assert.ok(entry, 'stored under the new key');
    assertNoWithheldValues(entry.value, 'stored unified directory');
    assert.doesNotMatch(JSON.stringify(entry.value), /"reviewCount":2880/);
  });

  it('an outage or an empty read stores no unified directory', async () => {
    for (const answer of [failed, { data: [], error: null }] satisfies Reply[]) {
      stored = [];
      reply = () => answer;
      const { getUnifiedDirectoryCompanies } = load<Unified>('./unified-directory');
      await assert.rejects(getUnifiedDirectoryCompanies(), { name: 'CompanyCatalogUnavailableError' });
      assert.deepEqual(stored.map((item) => item.key).filter((key) => key.startsWith('unified-')), []);
    }
  });
});

describe('cache keys', () => {
  it('unified directory entries stored with snapshot authority claims are not read', async () => {
    const fs = await import('node:fs');
    const source = fs.readFileSync('lib/directory/unified-directory.ts', 'utf8');
    for (const old of [
      "'unified-movers-directory-v26-no-seed'",
      "'unified-movers-directory-v27-no-third-party'",
      "'unified-movers-directory-v28-snapshot-claims'",
      "'unified-movers-directory-v29-authority-evidence'",
      "'unified-movers-directory-v30-listing-evidence'",
      "'unified-movers-directory-v31-authority-contract'",
    ]) {
      assert.equal(source.includes(old), false, old);
    }
    assert.ok(source.includes("'unified-movers-directory-v31-authority-contract-google-compliance'"));
  });
});
