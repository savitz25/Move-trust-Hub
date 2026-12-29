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
});
