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
  './first-screen',
  '../directory/unified-directory',
  '../directory/resolve-company',
];

let selects: string[] = [];
let stored: { key: string; value: unknown }[] = [];
let reply: (columns: string, ids: string[] | null) => Reply;

/** Stands in for Next's data cache: records what a successful call would store. */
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
        selects.push(columns);
        const query = {
          order: () => query,
          range: async () => reply(columns, null),
          in: async (_: string, ids: string[]) => reply(columns, ids),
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

const row = (id: string, name: string, extra: Row = {}): Row => ({
  id,
  slug: id,
  name,
  usdot_number: '2247505',
  mc_number: '',
  publication_state: 'PUBLISHABLE',
  ...extra,
});

beforeEach(() => {
  selects = [];
  stored = [];
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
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

function unconfigure() {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
}

function enableSeedMode() {
  process.env.MOVE_ENABLE_SEED_DATA = '1';
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
}

type Queries = typeof import('../supabase/queries/companies');
type FirstScreen = typeof import('./first-screen');
const failed: Reply = { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } };

describe('company catalog cache', () => {
  for (const [label, answer] of [
    ['failed', failed],
    ['empty', { data: [], error: null }],
  ] satisfies [string, Reply][]) {
    it(`throws catalog-unavailable after a ${label} read, serves no seed list, stores nothing`, async () => {
      reply = () => answer;
      const { getCompaniesCached } = load<Queries>('../supabase/queries/companies');
      await assert.rejects(getCompaniesCached(), { name: 'CompanyCatalogUnavailableError' });
      assert.deepEqual(stored, []);
    });

    it(`serves the seed list after a ${label} read only in explicit seed mode`, async () => {
      enableSeedMode();
      reply = () => answer;
      const { getCompaniesCached } = load<Queries>('../supabase/queries/companies');
      const companies = await getCompaniesCached();
      assert.ok(companies.some((company) => company.slug === 'allied-van-lines'));
      assert.deepEqual(stored, []);
    });
  }

  it('throws catalog-unavailable with no database configured', async () => {
    unconfigure();
    const { getCompaniesCached } = load<Queries>('../supabase/queries/companies');
    await assert.rejects(getCompaniesCached(), { name: 'CompanyCatalogUnavailableError' });
    assert.deepEqual(stored, []);
  });

  it('seed mode is ignored on Vercel and in production builds', async () => {
    for (const extra of [{ VERCEL: '1' }, { VERCEL_ENV: 'preview' }, { NODE_ENV: 'production' }]) {
      unconfigure();
      process.env.MOVE_ENABLE_SEED_DATA = '1';
      Object.assign(process.env, extra);
      const { getCompaniesCached } = load<Queries>('../supabase/queries/companies');
      await assert.rejects(getCompaniesCached(), { name: 'CompanyCatalogUnavailableError' }, JSON.stringify(extra));
      process.env = { ...env };
    }
  });

  it('stores a good read', async () => {
    reply = () => ({ data: [row('a', 'A Movers')], error: null });
    const { getCompaniesCached } = load<Queries>('../supabase/queries/companies');
    assert.deepEqual((await getCompaniesCached()).map((company) => company.slug), ['a']);
    assert.equal(stored.length, 1);
  });
});

describe('/compare first screen', () => {
  const catalog = Array.from({ length: 60 }, (_, n) =>
    row(`m${n}`, `Mover ${String(n).padStart(2, '0')}`)
  ).reverse();
  // The stored name is the legal entity; the public name is the DBA, which sorts first.
  catalog.push(row('dba', 'ZZZ HOLDINGS LLC', { fmcsa_legal_name: 'ZZZ HOLDINGS LLC', fmcsa_raw: { dbaName: 'AAA MOVERS' } }));

  const answer = (columns: string, ids: string[] | null): Reply =>
    ids
      ? { data: catalog.filter((item) => ids.includes(String(item.id))), error: null }
      : {
          data: catalog.map((item) => ({ ...item, raw_dba: (item.fmcsa_raw as Row | undefined)?.dbaName ?? null })),
          error: null,
        };

  it('lists the first 12 by public name and stores only those', async () => {
    reply = answer;
    const { getCompareFirstScreen } = load<FirstScreen>('./first-screen');
    const screen = await getCompareFirstScreen();
    assert.equal(screen.status, 'ok');
    const companies = screen.status === 'ok' ? screen.companies : [];
    assert.equal(companies.length, 12);
    assert.equal(companies[0]!.slug, 'dba');
    assert.equal(companies[1]!.name, 'Mover 00');
    assert.equal(stored.length, 1);
    assert.ok(JSON.stringify(stored[0]!.value).length < 100_000);
    // The scan names no whole JSON column.
    const scanned = selects[0]!.split(', ');
    for (const column of ['fmcsa_raw', 'verification_sources', 'rating_breakdown']) {
      assert.equal(scanned.includes(column), false, column);
    }
  });

  it('keeps reading down the names until enough companies are accepted', async () => {
    reply = answer;
    const { readFirstCompaniesByName } = load<Queries>('../supabase/queries/companies');
    const companies = await readFirstCompaniesByName({
      limit: 3,
      keep: (company) => Number(company.slug.slice(1)) >= 30,
    });
    assert.deepEqual(companies.map((company) => company.slug), ['m30', 'm31', 'm32']);
  });

  for (const [label, answer] of [
    ['failed', failed],
    ['empty', { data: [], error: null }],
  ] satisfies [string, Reply][]) {
    it(`is unavailable after a ${label} read, lists no sample companies, stores nothing, then waits`, async () => {
      reply = () => answer;
      const { getCompareFirstScreen } = load<FirstScreen>('./first-screen');
      assert.deepEqual(await getCompareFirstScreen(), { status: 'unavailable' });
      const reads = selects.length;
      assert.deepEqual(stored, []);
      assert.deepEqual(await getCompareFirstScreen(), { status: 'unavailable' });
      assert.equal(selects.length, reads);
    });
  }

  it('recovers on the first good read after the wait', async () => {
    reply = () => failed;
    const { getCompareFirstScreen } = load<FirstScreen>('./first-screen');
    const realNow = Date.now;
    try {
      assert.deepEqual(await getCompareFirstScreen(), { status: 'unavailable' });
      Date.now = () => realNow() + 61_000;
      reply = answer;
      const screen = await getCompareFirstScreen();
      assert.equal(screen.status === 'ok' && screen.companies.length, 12);
      assert.equal(stored.length, 1);
    } finally {
      Date.now = realNow;
    }
  });

  it('is unavailable with no database configured: a missing configuration never shows seeds', async () => {
    unconfigure();
    const { getCompareFirstScreen } = load<FirstScreen>('./first-screen');
    assert.deepEqual(await getCompareFirstScreen(), { status: 'unavailable' });
    assert.deepEqual(selects, []);
  });

  it('lists seed companies only in explicit seed mode', async () => {
    unconfigure();
    enableSeedMode();
    const { getCompareFirstScreen } = load<FirstScreen>('./first-screen');
    const screen = await getCompareFirstScreen();
    assert.equal(screen.status, 'ok');
    assert.equal(screen.status === 'ok' && screen.companies.length, 0);
    assert.deepEqual(stored, []);
  });

  it('index name matches the mapped public name', () => {
    const { companyNameIndexEntry, mapCompanyRow } = load<Queries>('../supabase/queries/companies');
    const raws: Row[] = [
      { dbaName: 'BEST MOVERS', legalName: 'JOHN DOE LLC', dotNumber: 2247505 },
      { dbaName: 'OTHER CARRIER', legalName: 'OTHER LLC', dotNumber: 999 },
      { dba_name: 'Snake Movers', legal_name: 'Snake LLC' },
    ];
    for (const raw of raws) {
      const full = row('x', 'JOHN DOE LLC', { fmcsa_raw: raw });
      const narrow = {
        ...row('x', 'JOHN DOE LLC'),
        raw_dba: raw.dbaName ?? null,
        raw_dba_snake: raw.dba_name ?? null,
        raw_legal: raw.legalName ?? null,
        raw_legal_snake: raw.legal_name ?? null,
        raw_dot: raw.dotNumber == null ? null : String(raw.dotNumber),
      };
      assert.equal(companyNameIndexEntry(narrow).name, mapCompanyRow(full).name);
    }
  });
});

type Unified = typeof import('../directory/unified-directory');

describe('unified directory cache', () => {
  for (const [label, answer] of [
    ['failed', failed],
    ['empty', { data: [], error: null }],
  ] satisfies [string, Reply][]) {
    it(`throws catalog-unavailable after a ${label} company read and stores nothing`, async () => {
      reply = () => answer;
      const { getUnifiedDirectoryCompanies } = load<Unified>('../directory/unified-directory');
      await assert.rejects(getUnifiedDirectoryCompanies(), { name: 'CompanyCatalogUnavailableError' });
      assert.deepEqual(
        stored.map((entry) => entry.key).filter((key) => key !== 'directory-assignment-counties-v1'),
        []
      );
    });

    it(`builds an uncached seed directory after a ${label} read only in explicit seed mode`, async () => {
      enableSeedMode();
      reply = () => answer;
      const { getUnifiedDirectoryCompanies } = load<Unified>('../directory/unified-directory');
      const companies = await getUnifiedDirectoryCompanies();
      assert.ok(companies.some((company) => company.slug === 'allied-van-lines'));
      assert.deepEqual(
        stored.map((entry) => entry.key).filter((key) => key !== 'directory-assignment-counties-v1'),
        []
      );
    });
  }

  it('throws catalog-unavailable with no database configured', async () => {
    unconfigure();
    const { getUnifiedDirectoryCompanies } = load<Unified>('../directory/unified-directory');
    await assert.rejects(getUnifiedDirectoryCompanies(), { name: 'CompanyCatalogUnavailableError' });
  });

  it('stores the directory built from a good read, and recovers after a failure', async () => {
    reply = () => failed;
    let mod = load<Unified>('../directory/unified-directory');
    await assert.rejects(mod.getUnifiedDirectoryCompanies());
    reply = () => ({ data: [row('live-mover', 'Live Movers', { publication_state: 'PUBLISHABLE' })], error: null });
    mod = load<Unified>('../directory/unified-directory');
    await mod.getUnifiedDirectoryCompanies();
    const keys = stored.map((entry) => entry.key);
    assert.ok(keys.includes('companies-directory-v23-authority-evidence-google-compliance'));
    assert.ok(keys.includes('unified-movers-directory-v31-authority-contract-google-compliance'));
    const unified = stored.find((entry) => entry.key === 'unified-movers-directory-v31-authority-contract-google-compliance')!.value as { slug: string }[];
    assert.ok(unified.some((company) => company.slug === 'live-mover'));
    const live = stored.find((entry) => entry.key === 'companies-directory-v23-authority-evidence-google-compliance')!.value as { slug: string }[];
    assert.deepEqual(live.map((company) => company.slug), ['live-mover']);
  });
});

type Resolve = typeof import('../directory/resolve-company');

describe('profile slug resolution', () => {
  it('a slug missing from the live list is not found; no seed record stands in', async () => {
    const { resolveCompanyBySlug } = load<Resolve>('../directory/resolve-company');
    assert.equal(await resolveCompanyBySlug('allied-van-lines', []), undefined);
  });

  it('the seed record stands in only in explicit seed mode', async () => {
    enableSeedMode();
    const { resolveCompanyBySlug } = load<Resolve>('../directory/resolve-company');
    assert.equal((await resolveCompanyBySlug('allied-van-lines', []))?.slug, 'allied-van-lines');
  });
});
