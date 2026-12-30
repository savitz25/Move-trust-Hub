import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import type { FmcsaCarrierSnapshot } from '@/lib/fmcsa/refresh/types';
import type { CompanySuggestionRow } from './approve';

type Row = Record<string, unknown>;

const OWN = '5300001';
const OTHER = '9999999';

let liveSnapshot: FmcsaCarrierSnapshot | null = null;
let lookups: string[] = [];
/** Every database call. Writes are insert, update, upsert, delete and any RPC. */
let calls: Array<{ op: string; value?: unknown }> = [];
let companies: Row[] = [];
let outsideWork: string[] = [];

/** In-memory companies table. RPCs answer "not installed", so publishing uses a plain insert. */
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
        is: (key: string, value: unknown) => (key in (companies[0] ?? {}) && filters.push([key, value]), api),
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
    fetchFmcsaCarrierSnapshot: async (usdot: string) => (lookups.push(usdot), liveSnapshot),
  },
});
mock.module('@/lib/logging/logger', {
  namedExports: { logger: { info() {}, warn() {}, error() {}, debug() {} } },
});
mock.module('@/lib/suggestions/suggestion-enrichment-storage', {
  namedExports: {
    resolveApprovalEnrichment: async () => (outsideWork.push('enrichment'), { google: null, publicScrape: null }),
  },
});
mock.module('@/lib/suggestions/resolve-company-contact', {
  namedExports: {
    resolveCompanyContact: async (input: { fmcsaPhone?: string | null; fmcsaAddress?: string | null }) => (
      outsideWork.push('contact'),
      { phone: input.fmcsaPhone ?? null, email: null, website: null, address: input.fmcsaAddress ?? null }
    ),
  },
});

const approveModule = import('./approve');

beforeEach(() => {
  liveSnapshot = null;
  lookups = [];
  calls = [];
  companies = [];
  outsideWork = [];
});

function carrierRaw(dotNumber: string, extra: Row = {}): Row {
  return {
    dotNumber,
    legalName: `Carrier ${dotNumber} LLC`,
    allowedToOperate: 'Y',
    commonAuthorityStatus: 'A',
    statusCode: 'A',
    phyStreet: '1 Main St',
    phyCity: 'Miami',
    phyState: 'FL',
    phyZipcode: '33101',
    telephone: '3055550100',
    ...extra,
  };
}

/** USDOT-only record: no interstate authority, so approval would reroute to intrastate. */
const NO_AUTHORITY = {
  allowedToOperate: 'N',
  commonAuthorityStatus: 'N',
  contractAuthorityStatus: 'N',
  brokerAuthorityStatus: 'N',
};

function snapshot(dotNumber: string, raw: Row): FmcsaCarrierSnapshot {
  return {
    dotNumber,
    legalName: String(raw.legalName),
    allowedToOperate: true,
    authorityActive: raw.commonAuthorityStatus === 'A',
    outOfService: false,
    safetyRating: 'Satisfactory',
    complaintsLast12m: 0,
    shipments: 1000,
    revocationDate: null,
    raw,
  } as FmcsaCarrierSnapshot;
}

function suggestion(overrides: Partial<CompanySuggestionRow> = {}): CompanySuggestionRow {
  return {
    id: 'suggestion-1',
    name: 'Harbor Movers',
    usdot: OWN,
    mc_number: null,
    details: null,
    legal_name: 'Harbor Movers LLC',
    headquarters: 'Miami, FL',
    phone: null,
    authority_status: null,
    fmcsa_preview: null,
    fmcsa_raw: null,
    service_scope: 'interstate',
    selected_counties: null,
    ...overrides,
  };
}

const counties = [
  { stateSlug: 'florida', countySlug: 'miami-dade', stateCode: 'FL', countyName: 'Miami-Dade' },
] as unknown as CompanySuggestionRow['selected_counties'];

const reroutes = {
  selected_counties: counties,
  authority_status: 'NOT AUTHORIZED',
  fmcsa_preview: { usdotStatus: 'ACTIVE' } as never,
};

type Case = { live?: FmcsaCarrierSnapshot; suggestion?: Partial<CompanySuggestionRow>; source: string };

const mismatches: Record<string, Case> = {
  'live lookup returns another carrier': {
    live: snapshot(OTHER, carrierRaw(OTHER)),
    source: 'live FMCSA lookup',
  },
  'live snapshot is labelled correctly but its record is another carrier': {
    live: snapshot(OWN, carrierRaw(OTHER)),
    source: 'live FMCSA record',
  },
  'stored suggestion record is another carrier': {
    suggestion: { fmcsa_raw: carrierRaw(OTHER) as never },
    source: 'stored FMCSA record',
  },
  'live mismatch without authority does not reroute to intrastate': {
    live: snapshot(OTHER, carrierRaw(OTHER, NO_AUTHORITY)),
    suggestion: reroutes,
    source: 'live FMCSA lookup',
  },
  'stored mismatch without authority does not reroute to intrastate': {
    suggestion: {
      ...reroutes,
      fmcsa_raw: carrierRaw(OTHER, NO_AUTHORITY) as never,
    },
    source: 'stored FMCSA record',
  },
  'stored mismatch on a suggestion that is already intrastate': {
    suggestion: { fmcsa_raw: carrierRaw(OTHER) as never, service_scope: 'intrastate', selected_counties: counties },
    source: 'stored FMCSA record',
  },
};

for (const [label, item] of Object.entries(mismatches)) {
  test(`USDOT mismatch writes nothing: ${label}`, async () => {
    const { approveSuggestionToCompany } = await approveModule;
    liveSnapshot = item.live ?? null;
    await assert.rejects(approveSuggestionToCompany(suggestion(item.suggestion)), (error: Error) => {
      assert.match(error.message, /^USDOT mismatch: this suggestion is for USDOT 5300001/);
      assert.ok(error.message.includes(`the ${item.source} is for USDOT 9999999`), error.message);
      return true;
    });
    assert.deepEqual(lookups, item.live ? [OWN] : []);
    assert.deepEqual(calls, [], 'no insert, update, upsert, delete or RPC');
    assert.deepEqual(companies, []);
    assert.deepEqual(outsideWork, [], 'stops before enrichment and contact lookups');
  });
}

const matches: Record<string, Case> = {
  'live lookup': { live: snapshot(OWN, carrierRaw(OWN)), source: '' },
  'live lookup with leading zeros': { live: snapshot(`0${OWN}`, carrierRaw(`00${OWN}`)), source: '' },
  'stored suggestion record': { suggestion: { fmcsa_raw: carrierRaw(OWN) as never }, source: '' },
};

for (const [label, item] of Object.entries(matches)) {
  test(`matching USDOT still publishes: ${label}`, async () => {
    const { approveSuggestionToCompany } = await approveModule;
    liveSnapshot = item.live ?? null;
    const published = await approveSuggestionToCompany(suggestion(item.suggestion));
    const inserts = calls.filter((call) => call.op === 'insert').map((call) => call.value as Row);
    assert.equal(inserts.length, 1);
    assert.equal(inserts[0].usdot_number, OWN);
    assert.equal(inserts[0].is_verified, true);
    assert.equal(inserts[0].service_scope, 'interstate');
    assert.equal(inserts[0].phone, '3055550100');
    assert.equal(published?.slug, inserts[0].slug);
    assert.equal(calls.filter((call) => call.op === 'update').length, 1, 'enrichment still runs');
  });
}

// Control for the two reroute mismatches above: the same data with a matching USDOT does reroute.
for (const source of ['live', 'stored']) {
  test(`a matching carrier without interstate authority still reroutes to intrastate: ${source}`, async () => {
    const { approveSuggestionToCompany } = await approveModule;
    const raw = carrierRaw(OWN, NO_AUTHORITY);
    if (source === 'live') liveSnapshot = snapshot(OWN, raw);
    await approveSuggestionToCompany(
      suggestion({ ...reroutes, fmcsa_raw: source === 'stored' ? (raw as never) : null })
    );
    const insert = calls.find((call) => call.op === 'insert')?.value as Row;
    assert.equal(insert.service_scope, 'intrastate');
    assert.equal(insert.usdot_number, null);
  });
}
