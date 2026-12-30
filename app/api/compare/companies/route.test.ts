import assert from 'node:assert/strict';
import Module from 'node:module';
import { afterEach, describe, it } from 'node:test';

type Loader = { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
const loader = Module as unknown as Loader;
const original = loader._load;

function loadRoute(getCompanyBySlugAsync: (slug: string) => Promise<unknown>) {
  loader._load = function (request, parent, isMain) {
    if (request === '@/lib/data-server') return { getCompanyBySlugAsync };
    return original.call(this, request, parent, isMain);
  };
  const path = require.resolve('./route');
  delete require.cache[path];
  return require(path) as typeof import('./route');
}

afterEach(() => {
  loader._load = original;
});

describe('GET /api/compare/companies', () => {
  it('returns a publishable company and drops held, missing, and unrecorded complaint zeros', async () => {
    const companies: Record<string, unknown> = {
      live: {
        id: 'live',
        name: 'Live Movers',
        slug: 'live',
        publicationState: 'PUBLISHABLE',
        reputationScore: 12,
        fmcsaComplaints: 0,
        fmcsaComplaintsRecorded: false,
        complaintsLast12m: 0,
      },
      held: {
        id: 'held',
        name: 'Stevens',
        slug: 'held',
        usdotNumber: '72029',
        publicationState: 'VERIFIED',
        reputationScore: 12,
        fmcsaComplaints: 4,
        fmcsaComplaintsRecorded: true,
      },
      missing: {
        id: 'missing',
        name: 'Missing State',
        slug: 'missing',
        publicationState: null,
        reputationScore: 12,
        fmcsaComplaints: 0,
        fmcsaComplaintsRecorded: false,
      },
      recorded: {
        id: 'recorded',
        name: 'Recorded Zero',
        slug: 'recorded',
        publicationState: 'INDEXABLE',
        reputationScore: 3,
        fmcsaComplaints: 0,
        fmcsaComplaintsRecorded: true,
      },
    };
    const { GET } = loadRoute(async (slug) => companies[slug] ?? null);
    const res = await GET(
      new Request('https://www.movetrusthub.com/api/compare/companies?add=live,held,missing,recorded')
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as { companies: Array<Record<string, unknown>> };
    const names = body.companies.map((company) => company.name);
    assert.deepEqual(names, ['Live Movers', 'Recorded Zero']);
    const live = body.companies[0]!;
    const recorded = body.companies[1]!;
    assert.equal('publicationState' in live, false);
    assert.equal('fmcsaComplaints' in live, false);
    assert.equal('publicationState' in recorded, false);
    assert.equal(recorded.fmcsaComplaints, 0);
  });
});
