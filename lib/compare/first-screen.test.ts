import assert from 'node:assert/strict';
import Module from 'node:module';
import { afterEach, beforeEach, describe, it } from 'node:test';

type Loader = { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
type Row = Record<string, unknown>;
type Reply = { data: Row[] | null; error: { code: string; message: string } | null };

const loader = Module as unknown as Loader;
const original = loader._load;
const env = { ...process.env };
const TARGETS = ['../supabase/queries/companies', './first-screen'];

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
  authority_active: true,
  entity_type: 'Carrier',
  service_scope: 'interstate',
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

type Queries = typeof import('../supabase/queries/companies');
type FirstScreen = typeof import('./first-screen');
const failed: Reply = { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } };

describe('company catalog cache', () => {
  for (const [label, answer] of [
    ['failed', failed],
    ['empty', { data: [], error: null }],
  ] satisfies [string, Reply][]) {
    it(`serves the seed list after a ${label} read, and stores nothing`, async () => {
      reply = () => answer;
      const { getCompaniesCached } = load<Queries>('../supabase/queries/companies');
      const companies = await getCompaniesCached();
      assert.ok(companies.some((company) => company.slug === 'allied-van-lines'));
      assert.deepEqual(stored, []);
    });
  }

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
    const companies = await getCompareFirstScreen();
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

  it('serves seeds uncached after a failure, then waits before reading again', async () => {
    reply = () => failed;
    const { getCompareFirstScreen } = load<FirstScreen>('./first-screen');
    const first = await getCompareFirstScreen();
    const reads = selects.length;
    assert.ok(first.length > 0);
    assert.deepEqual(stored, []);
    await getCompareFirstScreen();
    assert.equal(selects.length, reads);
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
