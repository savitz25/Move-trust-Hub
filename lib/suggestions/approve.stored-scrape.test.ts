import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { CompanySuggestionRow } from './approve';

type Row = Record<string, unknown>;

const calls: Array<{ op: string; value?: unknown }> = [];
const companies: Row[] = [];

function fakeAdmin() {
  return {
    rpc: async (name: string) => {
      calls.push({ op: `rpc:${name}` });
      return { data: null, error: { code: 'PGRST202', message: `Could not find the function ${name}` } };
    },
    from(table: string) {
      const filters: Array<[string, unknown]> = [];
      let patch: Row | null = null;
      const rows = () =>
        table === 'companies' ? companies.filter((row) => filters.every(([key, value]) => row[key] === value)) : [];
      const run = () => {
        const matched = rows();
        if (patch) for (const row of matched) Object.assign(row, patch);
        return { data: matched, error: null };
      };
      const api = {
        select: () => api,
        limit: () => api,
        order: () => api,
        eq: (key: string, value: unknown) => (filters.push([key, value]), api),
        is: (key: string, value: unknown) => (filters.push([key, value]), api),
        or: (expression: string) => (filters.push(['id', /^id\.eq\.([^,]+)/.exec(expression)?.[1]]), api),
        insert: async (row: Row) => {
          calls.push({ op: 'insert', value: row });
          companies.push({ ...row });
          return { data: null, error: null };
        },
        update: (value: Row) => (calls.push({ op: 'update', value }), (patch = value), api),
        upsert: async (value: Row) => (calls.push({ op: 'upsert', value }), { data: null, error: null }),
        delete: () => (calls.push({ op: 'delete' }), api),
        maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
        then: (resolve: (value: unknown) => unknown) => resolve(run()),
      };
      return api;
    },
  };
}

mock.module('@/lib/supabase/admin', {
  namedExports: { createAdminClient: fakeAdmin, isSupabaseAdminConfigured: () => true },
});
mock.module('@/lib/fmcsa/refresh/fetch-carrier', {
  namedExports: {
    fetchFmcsaCarrierSnapshot: async () => {
      throw new Error('approval must not fetch FMCSA for this fixture');
    },
  },
});
mock.module('@/lib/logging/logger', {
  namedExports: { logger: { info() {}, warn() {}, error() {}, debug() {} } },
});
mock.module('@/lib/suggestions/resolve-company-contact', {
  namedExports: {
    resolveCompanyContact: async () => ({ phone: '3055550100', email: null, website: null, address: '1 Main St' }),
  },
});

const approveModule = import('./approve');

test('approval does not copy stored BBB, Yelp, or Trustpilot scrape onto the new company', async () => {
  const { approveSuggestionToCompany } = await approveModule;
  const suggestion = {
    id: 'suggestion-scrape',
    name: 'Harbor Movers',
    usdot: '5300001',
    mc_number: null,
    details: null,
    legal_name: 'Harbor Movers LLC',
    headquarters: 'Miami, FL',
    phone: null,
    authority_status: 'AUTHORIZED',
    fmcsa_preview: null,
    fmcsa_raw: {
      dotNumber: '5300001',
      legalName: 'Harbor Movers LLC',
      allowedToOperate: 'Y',
      commonAuthorityStatus: 'A',
      statusCode: 'A',
      phyStreet: '1 Main St',
      phyCity: 'Miami',
      phyState: 'FL',
      phyZipcode: '33101',
      telephone: '3055550100',
    },
    service_scope: 'interstate',
    selected_counties: null,
    google_data: {
      source: 'google_places_api',
      place_id: 'ChIJkeptplace1',
      name: 'Harbor Movers',
      rating: 4.8,
      review_count: 80,
    },
    public_scrape_data: {
      bbb_rating: 'A+',
      bbb_accredited: true,
      yelp_rating: 3.5,
      trustpilot_rating: 4.2,
      sources: { bbb: { status: 'ok' }, yelp: { status: 'ok' }, trustpilot: { status: 'ok' } },
    },
  } as CompanySuggestionRow;

  await approveSuggestionToCompany(suggestion);
  const insert = calls.find((call) => call.op === 'insert')?.value as Row;
  assert.ok(insert);
  assert.equal(insert.bbb_rating, 'NR');
  assert.equal(insert.bbb_accredited, false);
  assert.equal(insert.public_scrape_data, null);
  assert.equal(insert.overall_rating, 0);
  assert.equal(insert.review_count, 0);
  const stored = JSON.stringify(insert);
  assert.equal(stored.includes('A+'), false);
  assert.equal(stored.includes('yelp'), false);
  assert.equal(stored.includes('trustpilot'), false);
  assert.equal(stored.includes('3.5'), false);
  assert.equal(stored.includes('4.2'), false);
  assert.equal((insert.google_data as { place_id?: string } | null)?.place_id, 'ChIJkeptplace1');
});
