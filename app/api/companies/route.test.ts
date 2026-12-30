import assert from 'node:assert/strict';
import Module from 'node:module';
import { afterEach, describe, it } from 'node:test';
import { CompanyCatalogUnavailableError } from '@/lib/companies/seed-data-mode';

type Loader = { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
const loader = Module as unknown as Loader;
const original = loader._load;

function loadRoute(getAllCompanies: () => Promise<unknown[]>) {
  loader._load = function (request, parent, isMain) {
    if (request === '@/lib/data-server') return { getAllCompanies };
    if (request === '@/lib/edge-config/get-performance-flags') return { getPerformanceFlags: async () => ({}) };
    return original.call(this, request, parent, isMain);
  };
  const path = require.resolve('./route');
  delete require.cache[path];
  return require(path) as typeof import('./route');
}

afterEach(() => {
  loader._load = original;
});

describe('GET /api/companies', () => {
  it('answers 503, uncached, with no companies when the catalog is unavailable', async () => {
    const { GET } = loadRoute(async () => {
      throw new CompanyCatalogUnavailableError('company catalog unavailable: read timed out');
    });
    const res = await GET(new Request('https://www.movetrusthub.com/api/companies'));
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('retry-after'), '60');
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.error, 'catalog_unavailable');
    assert.equal('companies' in body, false);
  });

  it('rethrows other errors', async () => {
    const { GET } = loadRoute(async () => {
      throw new Error('bug');
    });
    await assert.rejects(GET(new Request('https://www.movetrusthub.com/api/companies')), /bug/);
  });

  it('pages only publishable companies and omits an unrecorded complaint zero', async () => {
    const { GET } = loadRoute(async () => [
      {
        id: 'held',
        name: 'Held Movers',
        slug: 'held',
        usdotNumber: '72029',
        publicationState: 'PUBLISHABLE',
        reputationScore: 10,
        fmcsaComplaints: 0,
        fmcsaComplaintsRecorded: false,
      },
      {
        id: 'hidden',
        name: 'Hidden Movers',
        slug: 'hidden',
        usdotNumber: '1111111',
        publicationState: null,
        reputationScore: 10,
        fmcsaComplaints: 0,
        fmcsaComplaintsRecorded: false,
      },
      {
        id: 'ingested',
        name: 'Ingested Movers',
        slug: 'ingested',
        usdotNumber: '2222222',
        publicationState: 'INGESTED',
        reputationScore: 10,
        fmcsaComplaints: 0,
        fmcsaComplaintsRecorded: false,
      },
      {
        id: 'live',
        name: 'Live Movers',
        slug: 'live',
        usdotNumber: '3333333',
        publicationState: 'INDEXABLE',
        reputationScore: 10,
        fmcsaComplaints: 0,
        fmcsaComplaintsRecorded: false,
      },
      {
        id: 'also',
        name: 'Also Movers',
        slug: 'also',
        usdotNumber: '4444444',
        publicationState: 'VERIFIED',
        reputationScore: 9,
        fmcsaComplaints: 0,
        fmcsaComplaintsRecorded: true,
      },
    ]);
    const res = await GET(new Request('https://www.movetrusthub.com/api/companies?limit=1&offset=0'));
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      total: number;
      count: number;
      hasMore: boolean;
      companies: Array<Record<string, unknown>>;
    };
    assert.equal(body.total, 2);
    assert.equal(body.count, 1);
    assert.equal(body.hasMore, true);
    assert.equal(body.companies[0]?.name, 'Also Movers');
    assert.equal('publicationState' in body.companies[0]!, false);
    assert.equal(body.companies[0]?.fmcsaComplaints, 0);
    const next = await GET(new Request('https://www.movetrusthub.com/api/companies?limit=1&offset=1'));
    const page = (await next.json()) as { companies: Array<Record<string, unknown>> };
    assert.equal(page.companies[0]?.name, 'Live Movers');
    assert.equal('fmcsaComplaints' in page.companies[0]!, false);
    assert.equal('publicationState' in page.companies[0]!, false);
  });
});
