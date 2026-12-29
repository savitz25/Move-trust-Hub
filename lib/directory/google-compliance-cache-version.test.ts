/**
 * A deployment keeps the Vercel data cache. These four keys are the public
 * Company payloads that can still hold a Places contact, a rating, a review
 * count, or reputation order. The google-compliance suffix misses that
 * generation. v24, v32, and v7 stay unused so the publication-boundary change
 * can take the next integer without sharing a key.
 */
import assert from 'node:assert/strict';
import Module from 'node:module';
import { readFileSync } from 'node:fs';
import { afterEach, describe, it } from 'node:test';

type Loader = { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
type Row = Record<string, unknown>;

const RETIRED = {
  catalog: 'companies-directory-v23-authority-evidence',
  unified: 'unified-movers-directory-v31-authority-contract',
  directory: 'directory-first-screen-v6-authority-contract',
  compare: 'compare-first-screen-v6-authority-contract',
} as const;

const CURRENT = {
  catalog: 'companies-directory-v23-authority-evidence-google-compliance',
  unified: 'unified-movers-directory-v31-authority-contract-google-compliance',
  directory: 'directory-first-screen-v6-authority-contract-google-compliance',
  compare: 'compare-first-screen-v6-authority-contract-google-compliance',
} as const;

const SOURCES = [
  'lib/supabase/queries/companies.ts',
  'lib/directory/unified-directory.ts',
  'lib/directory/query-directory-page.ts',
  'lib/compare/first-screen.ts',
];

const STALE_SITE = 'https://stale-cache-places.example';
const STALE_PHONE = '5125550199';
const STALE_RATING = 9.91;
const STALE_REVIEWS = 424242;
const CENSUS_PHONE = '4045550100';

const loader = Module as unknown as Loader;
const original = loader._load;
const env = { ...process.env };

function quoted(key: string): string {
  return `'${key}'`;
}

describe('google-compliance cache generation', () => {
  it('retires the four public company cache keys and leaves the next integers free', () => {
    const combined = SOURCES.map((file) => readFileSync(file, 'utf8')).join('\n');
    for (const key of Object.values(CURRENT)) {
      assert.equal(combined.includes(quoted(key)), true, key);
    }
    for (const key of Object.values(RETIRED)) {
      assert.equal(combined.includes(quoted(key)), false, key);
    }
    assert.equal(combined.includes('companies-directory-v24'), false);
    assert.equal(combined.includes('unified-movers-directory-v32'), false);
    assert.equal(combined.includes('directory-first-screen-v7'), false);
    assert.equal(combined.includes('compare-first-screen-v7'), false);
    assert.match(readFileSync('lib/local-movers/approved-county-movers.ts', 'utf8'), /approved-county-movers-all-v13-no-third-party/);
    assert.match(readFileSync('lib/local-movers/approved-county-movers.ts', 'utf8'), /approved-county-movers-state-v14-authority-contract/);
    assert.match(readFileSync('lib/local-movers/approved-county-movers.ts', 'utf8'), /approved-county-movers-one-v13/);
    assert.match(readFileSync('lib/supabase/queries/companies.ts', 'utf8'), /company-sitemap-entries-v3-hold-exclusions/);
  });

  it('a stale cached catalog, unified list, directory page, and compare screen are not served', async () => {
    const staleCompany = (id: string, name: string, reputationScore: number) => ({
      id,
      slug: id,
      name,
      usdotNumber: '2247505',
      mcNumber: '',
      phone: STALE_PHONE,
      website: STALE_SITE,
      email: 'stale@stale-cache-places.example',
      physicalAddress: '99 Places Street',
      overallRating: STALE_RATING,
      reviewCount: STALE_REVIEWS,
      reputationScore,
    });
    // Reputation order: high score first. A fresh name order is the opposite.
    const staleList = [staleCompany('cache-order-b', 'Cache Order B', 90), staleCompany('cache-order-a', 'Cache Order A', 10)];
    const stalePage = { companies: staleList, total: 2, offset: 0, limit: 24, hasMore: false };
    const memory = new Map<string, unknown>([
      [RETIRED.catalog, staleList],
      [RETIRED.unified, staleList],
      [RETIRED.directory, stalePage],
      [RETIRED.compare, staleList],
    ]);
    const servedStale: string[] = [];
    const registered: string[] = [];

    const row = (id: string, name: string, reputationScore: number): Row => ({
      id,
      slug: id,
      name,
      usdot_number: '2247505',
      mc_number: '',
      phone: STALE_PHONE,
      website: STALE_SITE,
      email: 'column@stale-cache-places.example',
      physical_address: '99 Places Street',
      overall_rating: STALE_RATING,
      review_count: STALE_REVIEWS,
      reputation_score: reputationScore,
      publication_state: 'PUBLISHABLE',
      fmcsa_raw: { dotNumber: '2247505', telephone: CENSUS_PHONE, phyStreet: '400 River Road', phyCity: 'Savannah', phyState: 'GA', phyZip: '31401' },
    });
    // The database page is already name order. Reputation score must not reorder it.
    const rows = [row('cache-order-a', 'Cache Order A', 10), row('cache-order-b', 'Cache Order B', 90)];

    function fakeUnstableCache(fn: () => Promise<unknown>, keys: string[]) {
      const key = keys[0]!;
      registered.push(key);
      return async () => {
        if (memory.has(key)) {
          if ((Object.values(RETIRED) as readonly string[]).includes(key)) servedStale.push(key);
          return memory.get(key);
        }
        const value = await fn();
        memory.set(key, value);
        return value;
      };
    }

    function fakeClient() {
      return {
        from: () => ({
          select() {
            const query = {
              or: () => query,
              order: () => query,
              range: async () => ({ data: rows, error: null, count: rows.length }),
              in: async (_column: string, ids: string[]) => ({
                data: rows.filter((item) => ids.includes(String(item.id))),
                error: null,
              }),
            };
            return query;
          },
        }),
      };
    }

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
    delete process.env.MOVE_ENABLE_SEED_DATA;
    delete process.env.SUPABASE_DB_URL;
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    loader._load = function (request, parent, isMain) {
      if (request === 'next/cache') return { unstable_cache: fakeUnstableCache, revalidateTag() {}, revalidatePath() {} };
      if (request === '@supabase/supabase-js') return { createClient: fakeClient };
      return original.call(this, request, parent, isMain);
    };

    const targets = [
      '../supabase/queries/companies',
      './unified-directory',
      './query-directory-page',
      '../compare/first-screen',
      './load-assignment-counties',
    ];
    for (const target of targets) delete require.cache[require.resolve(target)];

    try {
      const { getCompaniesCached } = require('../supabase/queries/companies') as typeof import('../supabase/queries/companies');
      const { getUnifiedDirectoryCompanies } = require('./unified-directory') as typeof import('./unified-directory');
      const { queryDirectoryFirstScreen } = require('./query-directory-page') as typeof import('./query-directory-page');
      const { getCompareFirstScreen } = require('../compare/first-screen') as typeof import('../compare/first-screen');

      const catalog = await getCompaniesCached();
      assert.deepEqual(catalog.slice(0, 2).map((company) => company.slug), ['cache-order-a', 'cache-order-b']);
      assert.equal(catalog[0]!.website, '');
      assert.equal(catalog[0]!.email, null);
      assert.equal(catalog[0]!.phone, CENSUS_PHONE);
      assert.equal(catalog[0]!.overallRating, 0);
      // A withheld public count is null. Either fresh value misses the cached Places count.
      assert.ok(catalog[0]!.reviewCount === 0 || catalog[0]!.reviewCount === null);
      assert.notEqual(catalog[0]!.reviewCount, STALE_REVIEWS);
      assert.doesNotMatch(JSON.stringify(catalog.slice(0, 2)), /stale-cache-places|99 Places Street|9\.91|424242/);

      const unified = await getUnifiedDirectoryCompanies();
      assert.equal(unified[0]!.slug, 'cache-order-a');
      assert.equal(unified[1]!.slug, 'cache-order-b');
      assert.doesNotMatch(JSON.stringify(unified.slice(0, 2)), /stale-cache-places|9\.91|424242/);

      const compare = await getCompareFirstScreen();
      assert.equal(compare.status, 'ok');
      const compared = compare.status === 'ok' ? compare.companies : [];
      assert.equal(compared[0]!.slug, 'cache-order-a');
      assert.equal(compared[0]!.website, '');
      assert.equal(compared[0]!.overallRating, 0);
      assert.ok(compared[0]!.reviewCount === 0 || compared[0]!.reviewCount === null);
      assert.notEqual(compared[0]!.reviewCount, STALE_REVIEWS);

      const directory = await queryDirectoryFirstScreen();
      assert.equal(directory.companies[0]!.slug, 'cache-order-a');
      assert.equal(directory.companies[1]!.slug, 'cache-order-b');
      assert.equal(directory.companies[0]!.website, '');
      assert.equal(directory.companies[0]!.reputationScore, 0);
      assert.doesNotMatch(JSON.stringify(directory), /stale-cache-places|9\.91|424242|99 Places Street/);

      for (const key of Object.values(CURRENT)) {
        assert.equal(registered.includes(key), true, key);
      }
      assert.deepEqual(servedStale, []);
    } finally {
      loader._load = original;
      process.env = { ...env };
      for (const target of targets) delete require.cache[require.resolve(target)];
    }
  });
});

afterEach(() => {
  loader._load = original;
  process.env = { ...env };
});
