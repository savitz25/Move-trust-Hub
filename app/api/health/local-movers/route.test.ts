import assert from 'node:assert/strict';
import Module from 'node:module';
import { afterEach, describe, it } from 'node:test';

type Loader = { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
const loader = Module as unknown as Loader;
const original = loader._load;

function loadRoute(opts: {
  isAdmin: boolean;
  onCountyLookup?: () => void;
  projectRef?: string;
}) {
  const projectRef = opts.projectRef ?? 'arepfylnilkjmyduhwbz';
  let countyLookups = 0;
  loader._load = function (request, parent, isMain) {
    if (request === '@/lib/admin/auth') {
      return { isAdminSession: async () => opts.isAdmin };
    }
    if (request === '@/lib/local-movers/get-movers-for-county-async') {
      return {
        getMoversForCountyAsync: async () => {
          countyLookups += 1;
          opts.onCountyLookup?.();
          return {
            movers: [],
            approvedCount: 0,
            catalogCount: 0,
            sourceMode: 'test',
          };
        },
      };
    }
    if (request === '@/lib/local-movers/approved-county-movers') {
      return {
        getAllApprovedMoversByCountyForHealth: async () => ({
          countyCount: 0,
          sample: {},
        }),
      };
    }
    if (request === '@/lib/supabase/config') {
      return {
        getSupabaseUrl: () => `https://${projectRef}.supabase.co`,
        isSupabaseAdminConfigured: () => true,
        isSupabaseConfigured: () => true,
      };
    }
    if (request === '@/lib/supabase/canonical-project') {
      return {
        CANONICAL_SUPABASE_PROJECT_REF: 'arepfylnilkjmyduhwbz',
        FORBIDDEN_SUPABASE_PROJECT_REF: 'forbiddenprojectrefxx',
        extractSupabaseProjectRef: () => projectRef,
        isForbiddenSupabaseUrl: () => false,
      };
    }
    return original.call(this, request, parent, isMain);
  };
  const path = require.resolve('./route');
  delete require.cache[path];
  const mod = require(path) as typeof import('./route');
  return { GET: mod.GET, countyLookups: () => countyLookups };
}

afterEach(() => {
  loader._load = original;
});

describe('GET /api/health/local-movers', () => {
  it('answers 401 and skips lookups without an admin session', async () => {
    const { GET, countyLookups } = loadRoute({ isAdmin: false });
    const res = await GET();
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.error, 'Unauthorized');
    assert.equal(countyLookups(), 0);
    assert.equal('supabase' in body, false);
    assert.equal('projectRef' in body, false);
  });

  it('omits Supabase project references from an admin response', async () => {
    const { GET, countyLookups } = loadRoute({
      isAdmin: true,
      projectRef: 'arepfylnilkjmyduhwbz',
    });
    const res = await GET();
    assert.equal(countyLookups() > 0, true);
    const text = await res.text();
    const body = JSON.parse(text) as {
      supabase?: Record<string, unknown>;
      checks?: Record<string, unknown>;
    };
    assert.ok(body.supabase);
    assert.equal('projectRef' in body.supabase, false);
    assert.equal('canonicalRef' in body.supabase, false);
    assert.equal('forbiddenRef' in body.supabase, false);
    assert.doesNotMatch(text, /arepfylnilkjmyduhwbz/);
    assert.doesNotMatch(text, /forbiddenprojectrefxx/);
    assert.doesNotMatch(text, /projectRef|canonicalRef|forbiddenRef/);
    assert.equal(typeof body.checks?.canonicalProject, 'boolean');
  });
});
