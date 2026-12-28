/**
 * MOVE-DATA-WRITE-INTEGRITY-002 acceptance.
 *
 * Runs the real lookup, scheduled runner, single-company refresh, and batch runner against a
 * mocked FMCSA API and an in-memory table. The table has no working delete: calling it fails.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { FMCSA_REFRESH_CONFIG } from './rate-limit';

type Row = Record<string, unknown>;
type Table = { client: unknown; companies: Row[]; changeLog: Row[]; deletes: number };

let table: Table;
mock.module('@/lib/supabase/admin', { namedExports: { createAdminClient: () => table.client } });
mock.module('@/lib/supabase/config', { namedExports: { isSupabaseAdminConfigured: () => true } });

const modules = Promise.all([
  import('@/lib/fmcsa/refresh/runner'),
  import('@/lib/fmcsa/refresh/single-company'),
  import('@/lib/fmcsa/refresh/batch-runner'),
  import('@/lib/fmcsa/refresh/observation'),
  import('@/lib/fmcsa/refresh/write-plan'),
  import('@/lib/fmcsa/refresh/inactive-dot'),
  import('@/lib/fmcsa/refresh/changes'),
]);

// No real API is called, so there is no rate limit to respect.
mock.module('@/lib/fmcsa/refresh/rate-limit', {
  namedExports: { FMCSA_REFRESH_CONFIG: { ...FMCSA_REFRESH_CONFIG, requestDelayMs: 0, retryBackoffMs: 0 }, sleep: async () => undefined },
});

const OLD_CHECK = '2026-11-01T00:00:00.000Z';
const DOT = '3624';

// ── in-memory table ──────────────────────────────────────────────────────────

function read(row: Row, path: string): unknown {
  const [column, ...keys] = path.split(/->>|->/);
  let value: unknown = row[column!];
  for (const key of keys) value = value && typeof value === 'object' ? (value as Row)[key] : null;
  return value ?? null;
}

function passesOr(row: Row, expression: string): boolean {
  return expression.split(/,(?=fmcsa_)/).some((part) => {
    if (part.endsWith('.is.null')) return read(row, part.slice(0, -'.is.null'.length)) === null;
    const lt = part.match(/^(.*)\.lt\."([^"]+)"$/);
    assert.ok(lt, `unexpected or() filter: ${part}`);
    const value = read(row, lt[1]!);
    return value !== null && String(value) < lt[2]!;
  });
}

function makeTable(companies: Row[]): Table {
  const store: Record<string, Row[]> = { companies, fmcsa_refresh_runs: [], fmcsa_change_log: [] };
  const state = { companies, changeLog: store.fmcsa_change_log!, deletes: 0 } as Table;
  state.client = {
    from(name: string) {
      const rows = store[name]!;
      const tests: Array<(row: Row) => boolean> = [];
      let op: 'select' | 'update' | 'insert' = 'select';
      let payload: Row | Row[] = {};
      let order: string | null = null;
      let limit = Infinity;
      const run = async () => {
        if (op === 'insert') {
          const added = (Array.isArray(payload) ? payload : [payload]).map((row) => ({ id: `n${rows.length}`, ...row }));
          rows.push(...added);
          return { data: added, count: added.length, error: null };
        }
        let hit = rows.filter((row) => tests.every((ok) => ok(row)));
        if (op === 'update') {
          for (const row of hit) Object.assign(row, structuredClone(payload));
        } else if (order) {
          const key = order;
          hit = [...hit].sort((a, b) => String(a[key] ?? '').localeCompare(String(b[key] ?? '')));
        }
        hit = hit.slice(0, limit);
        return { data: structuredClone(hit), count: hit.length, error: null };
      };
      const one = async () => {
        const { data } = await run();
        return { data: data[0] ?? null, error: null };
      };
      const api = {
        select: () => api,
        insert: (row: Row | Row[]) => ((op = 'insert'), (payload = row), api),
        update: (row: Row) => ((op = 'update'), (payload = row), api),
        delete: () => {
          state.deletes++;
          throw new Error('a refresh tried to delete a row');
        },
        eq: (path: string, value: unknown) => (tests.push((row) => read(row, path) === value), api),
        is: (path: string) => (tests.push((row) => read(row, path) === null), api),
        neq: (path: string, value: unknown) => (tests.push((row) => read(row, path) !== value), api),
        not: (path: string) => (tests.push((row) => read(row, path) !== null), api),
        or: (expression: string) => (tests.push((row) => passesOr(row, expression)), api),
        order: (path: string) => ((order ??= path), api),
        limit: (count: number) => ((limit = count), api),
        range: (from: number, to: number) => ((limit = to - from + 1), api),
        single: one,
        maybeSingle: one,
        then: (ok: (value: unknown) => unknown, fail?: (reason: unknown) => unknown) => run().then(ok, fail),
      };
      return api;
    },
  };
  return state;
}

/** A company with earlier, genuine observations and a legacy synthetic shipment count. */
function company(overrides: Row = {}): Row {
  return {
    id: 'co-1',
    slug: 'acme-moving',
    name: 'ACME MOVING LLC',
    headquarters: 'Miami, FL',
    usdot_number: DOT,
    mc_number: null,
    fmcsa_safety_rating: 'Satisfactory',
    fmcsa_complaints: 2,
    fmcsa_shipments: 4150,
    authority_active: true,
    out_of_service: false,
    complaints_last_12m: 2,
    revocation_date: null,
    data_hash: 'old',
    fmcsa_last_checked: OLD_CHECK,
    fmcsa_raw: {
      dotNumber: 3624,
      legalName: 'ACME MOVING LLC',
      allowedToOperate: 'Y',
      commonAuthorityStatus: 'A',
      _fmcsaComplaintEvidence: { status: 'verified', count: 2, source: 'fmcsa_complaints_api', retrievedAt: OLD_CHECK },
    },
    services: ['Full Service'],
    reputation_score: 77,
    overall_rating: null,
    review_count: 0,
    bbb_rating: 'NR',
    bbb_accredited: false,
    is_verified: true,
    years_in_business: null,
    updated_at: OLD_CHECK,
    last_updated: OLD_CHECK,
    ...overrides,
  };
}

/** Columns that hold facts or evidence dates. A failed attempt may change none of them. */
const FACTS = [
  'fmcsa_safety_rating', 'fmcsa_complaints', 'fmcsa_shipments', 'authority_active', 'out_of_service',
  'complaints_last_12m', 'data_hash', 'fmcsa_last_checked', 'reputation_score', 'last_updated', 'name', 'usdot_number',
] as const;
const facts = (row: Row) => Object.fromEntries(FACTS.map((key) => [key, row[key]]));

// ── mocked FMCSA API ─────────────────────────────────────────────────────────

const CARRIER: Row = {
  dotNumber: 3624,
  legalName: 'ACME MOVING LLC',
  allowedToOperate: 'Y',
  commonAuthorityStatus: 'A',
  contractAuthorityStatus: 'N',
  brokerAuthorityStatus: 'N',
  statusCode: 'A',
  safetyRating: 'S',
  oosDate: null,
  totalPowerUnits: 90,
  totalInspections: 400,
};

type Api = { carrier?: unknown; oos?: unknown; complaints?: unknown; names?: unknown };
/** `null` = HTTP 503. Anything else is the JSON body. */
let api: Api;
const requests: string[] = [];
const realFetch = globalThis.fetch;

beforeEach(() => {
  api = {};
  requests.length = 0;
  process.env.FMCSA_WEB_KEY = 'test-key';
  globalThis.fetch = (async (input: unknown) => {
    const { pathname } = new URL(String(input));
    requests.push(pathname);
    const body = (value: unknown, fallback: unknown) => (value === undefined ? fallback : value);
    let json: unknown;
    if (pathname.includes('/carriers/name/')) json = body(api.names, { content: [] });
    else if (pathname.endsWith('/complaints')) json = body(api.complaints, { complaintCount: 0 });
    else if (pathname.endsWith('/oos')) json = body(api.oos, { content: [] });
    else if (/\/(cargo-carried|operation-classification|authority)$/.test(pathname)) json = { content: [] };
    else json = body(api.carrier, { content: { carrier: CARRIER } });
    return { ok: json !== null, status: json === null ? 503 : 200, json: async () => structuredClone(json) };
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const carrier = (extra: Row) => ({ content: { carrier: { ...CARRIER, ...extra } } });

async function runScheduled(rows: Row[], mode: 'incremental' | 'full' = 'incremental', at = Date.parse('2026-12-29T06:00:00.000Z')) {
  const [{ runFmcsaRefresh }] = await modules;
  if (table?.companies !== rows) table = makeTable(rows);
  return runFmcsaRefresh(
    { mode, triggeredBy: 'cron' },
    { supabase: table.client as never, now: () => at, revalidate() {}, notify: async () => ({ emailSent: false, smsSent: false }) }
  );
}

async function runSingle(rows: Row[], force = false) {
  const [, { refreshSingleCompanyFmcsa }] = await modules;
  table = makeTable(rows);
  return refreshSingleCompanyFmcsa('co-1', { force }, { revalidate() {} });
}

async function runBatch(rows: Row[], dryRun = false) {
  const [, , { runFmcsaBatchRefresh }] = await modules;
  table = makeTable(rows);
  return runFmcsaBatchRefresh({ batch: 10, offset: 0, dryRun });
}

const attemptOf = (row: Row) => (row.fmcsa_raw as Row)._fmcsaRefreshAttempt as Row | undefined;

/** Every path that can write FMCSA facts. */
const PATHS: Array<[string, (rows: Row[]) => Promise<unknown>]> = [
  ['scheduled incremental', (rows) => runScheduled(rows)],
  ['scheduled full', (rows) => runScheduled(rows, 'full')],
  ['admin and portal single', (rows) => runSingle(rows, true)],
  ['single without force', (rows) => runSingle(rows, false)],
  ['operator batch', (rows) => runBatch(rows)],
];

for (const [label, run] of PATHS) {
  test(`${label}: genuine active authority is saved, with no shipment count or score`, async () => {
    const row = company({ authority_active: null, fmcsa_safety_rating: 'Not Rated' });
    await run([row]);
    assert.equal(row.authority_active, true);
    assert.equal(row.out_of_service, false);
    assert.equal(row.fmcsa_safety_rating, 'Satisfactory', 'FMCSA code S is Satisfactory, not Not Rated');
    assert.notEqual(row.fmcsa_last_checked, OLD_CHECK);
    assert.equal(row.fmcsa_shipments, 4150, 'legacy value is neither recomputed nor corrected');
    assert.equal(row.reputation_score, 77);
    assert.equal(attemptOf(row), undefined);
  });

  test(`${label}: allowed to operate without an active authority code is not authority`, async () => {
    api.carrier = carrier({ commonAuthorityStatus: 'I' });
    const row = company();
    await run([row]);
    assert.equal(row.authority_active, false);
    assert.notEqual(row.fmcsa_last_checked, OLD_CHECK, 'inactive codes are a complete observation');
  });

  test(`${label}: a record for another USDOT changes no fact and is held for review`, async () => {
    api.carrier = carrier({ dotNumber: 4000001, legalName: 'OTHER CARRIER' });
    const row = company();
    const before = facts(row);
    await run([row]);
    assert.deepEqual(facts(row), before);
    assert.equal((row.fmcsa_raw as Row).legalName, 'ACME MOVING LLC');
    assert.equal(attemptOf(row)?.outcome, 'review_hold');
    assert.deepEqual(attemptOf(row)?.reasons, ['identity_mismatch']);
  });

  test(`${label}: a record that names no USDOT is not assumed to be this company`, async () => {
    api.carrier = carrier({ dotNumber: undefined });
    const row = company();
    const before = facts(row);
    await run([row]);
    assert.deepEqual(facts(row), before);
    assert.deepEqual(attemptOf(row)?.reasons, ['identity_mismatch']);
  });

  test(`${label}: an inactive USDOT is kept and held, whatever the name search finds`, async () => {
    api.carrier = { content: null, message: 'The record matching USDOT Number = 3624 is INACTIVE in the SAFER database' };
    api.names = { content: [{ carrier: { ...CARRIER, dotNumber: 4000001, phyCity: 'MIAMI', phyState: 'FL' } }] };
    const row = company();
    const before = facts(row);
    await run([row]);
    assert.equal(table.deletes, 0);
    assert.equal(table.companies.length, 1);
    assert.deepEqual(facts(row), before);
    assert.equal(attemptOf(row)?.outcome, 'review_hold');
    assert.deepEqual(attemptOf(row)?.reasons, ['inactive_usdot']);
    assert.equal(JSON.stringify(row.fmcsa_raw).includes('4000001'), false, 'the other carrier is not stored');
  });

  test(`${label}: incomplete out-of-service evidence does not write false or move the check date`, async () => {
    for (const oos of [null, {}, { content: null }, { content: 'error' }, { content: [{ oos: { oosReason: 'X' } }] }]) {
      api.oos = oos;
      const row = company({ out_of_service: true });
      await run([row]);
      assert.equal(row.out_of_service, true, `kept for ${JSON.stringify(oos)}`);
      assert.equal(row.fmcsa_last_checked, OLD_CHECK);
      assert.equal(row.data_hash, 'old');
      assert.equal(row.last_updated, OLD_CHECK);
      assert.equal(row.authority_active, true, 'the part that was observed is saved');
      assert.equal(attemptOf(row)?.outcome, 'incomplete');
    }
  });

  test(`${label}: missing complaints are not a zero, and a recorded zero is`, async () => {
    api.complaints = null;
    const missing = company();
    await run([missing]);
    assert.equal(missing.fmcsa_complaints, 2, 'earlier verified count kept');
    assert.equal(missing.complaints_last_12m, 2);
    const never = company({ fmcsa_complaints: null, complaints_last_12m: null, fmcsa_raw: null });
    await run([never]);
    assert.equal(never.fmcsa_complaints, null);
    assert.equal(never.complaints_last_12m, null);
    api.complaints = { complaintCount: 0 };
    const zero = company();
    await run([zero]);
    assert.equal(zero.fmcsa_complaints, 0);
    assert.equal(zero.complaints_last_12m, 0);
  });
}

test('an FMCSA outage is not an inactive USDOT: nothing changes except the attempt', async () => {
  const [, , , , { readRefreshAttempt }] = await modules;
  api.carrier = null;
  const row = company();
  const before = facts(row);
  const result = await runScheduled([row]);
  assert.equal(result.companiesFailed, 1);
  assert.deepEqual(facts(row), before);
  const attempt = readRefreshAttempt(row.fmcsa_raw)!;
  assert.equal(attempt.outcome, 'failed');
  assert.deepEqual(attempt.reasons, ['source_error']);
  assert.equal(attempt.retryAfter, '2026-12-30T06:00:00.000Z');
  assert.equal(requests.some((path) => path.includes('/carriers/name/')), false, 'no name search during an outage');
  assert.equal((row.fmcsa_raw as Row).legalName, 'ACME MOVING LLC');
});

test('lookup answers are classified by what they say', async () => {
  const [, , , , , { classifyDotLookupResponse }] = await modules;
  const kind = (json: Row | null) => classifyDotLookupResponse(DOT, json).kind;
  assert.equal(kind(null), 'source_error');
  assert.equal(kind({ content: 'Webkey not found' }), 'source_error');
  assert.equal(kind({ content: 'USDOT 3624 is INACTIVE in the SAFER database' }), 'inactive');
  assert.equal(kind({ content: null, message: 'Webkey not found' }), 'source_error');
  assert.equal(kind({}), 'source_error');
  assert.equal(kind({ content: null }), 'not_found');
  assert.equal(kind({ content: null, message: 'USDOT 3624 is INACTIVE in the SAFER database' }), 'inactive');
  assert.equal(kind({ content: { carrier: CARRIER } }), 'found');
});

test('operating authority: every combination that is not established stays unknown', async () => {
  const [, , , { observeOperatingAuthority }] = await modules;
  const value = (extra: Row) => observeOperatingAuthority({ ...CARRIER, ...extra }).value;
  assert.equal(value({}), true);
  assert.equal(value({ allowedToOperate: 'N' }), false);
  assert.equal(value({ allowedToOperate: undefined }), null);
  assert.equal(value({ allowedToOperate: undefined, allowToOperate: 'Y' }), true);
  assert.equal(value({ commonAuthorityStatus: undefined, contractAuthorityStatus: undefined, brokerAuthorityStatus: undefined }), null);
  assert.equal(value({ commonAuthorityStatus: 'P' }), null);
  const brokerOnly = { commonAuthorityStatus: 'N', brokerAuthorityStatus: 'A' };
  assert.equal(value(brokerOnly), true);
  assert.equal(value({ ...brokerOnly, censusTypeId: { censusTypeDesc: 'BROKER' } }), true);
  assert.equal(value({ ...brokerOnly, censusTypeId: { censusTypeDesc: 'CARRIER' } }), null);
});

test('out of service: carrier record, order list, and contradictions', async () => {
  const [, , , { observeOutOfService, readOosListResponse }] = await modules;
  const order = { content: [{ oos: { oosDate: '2026-05-01', oosReason: 'IMH' } }] };
  const value = (extra: Row, json: Row | null) => observeOutOfService({ ...CARRIER, ...extra }, readOosListResponse(json)).value;
  assert.equal(value({}, { content: [] }), false);
  assert.equal(value({ outOfService: 'Y' }, null), true, 'the carrier record alone is enough');
  assert.equal(value({ oosDate: '2026-05-01' }, null), true);
  assert.equal(value({ allowedToOperate: 'N' }, order), true, 'array rows are read');
  assert.equal(value({}, order), null, 'a dated order beside allowedToOperate=Y is a contradiction');
  assert.equal(value({}, { content: { oos: [] } }), false, 'keyed form still accepted');
});

test('contradictory out-of-service rows are not stored for readers to show as current', async () => {
  api.oos = { content: [{ oos: { oosDate: '2019-05-01' } }] };
  const row = company();
  await runScheduled([row]);
  const supplemental = (row.fmcsa_raw as Row)._supplemental as Row;
  assert.equal('oos' in supplemental, false);
  assert.deepEqual(supplemental.failedRequests, { oos: true });
  assert.deepEqual(attemptOf(row)?.reasons, ['out_of_service_evidence_conflicts']);
});

test('unknown facts are cleared only when the stored record was another carrier', async () => {
  api.oos = null;
  const row = company({ fmcsa_raw: { dotNumber: 999, legalName: 'SOMEONE ELSE', allowedToOperate: 'Y' } });
  await runScheduled([row]);
  assert.equal(row.out_of_service, null);
  assert.equal(row.fmcsa_last_checked, null);
  assert.equal(row.authority_active, true);
});

test('failed companies wait for their retry date, so the rest of the directory is still checked', async () => {
  const rows = [company(), company({ id: 'co-2', slug: 'second', fmcsa_last_checked: '2026-11-02T00:00:00.000Z' })];
  api.carrier = null;
  const day = (n: number) => Date.parse('2026-12-29T06:00:00.000Z') + n * 86_400_000;
  await runScheduled(rows, 'incremental', day(0));
  requests.length = 0;
  const sameDay = await runScheduled(rows, 'incremental', day(0) + 3_600_000);
  assert.equal(sameDay.companiesTotal, 0);
  api.carrier = undefined;
  const later = await runScheduled(rows, 'incremental', day(1) + 60_000);
  assert.equal(later.companiesTotal, 2);
  assert.equal(attemptOf(rows[0]!), undefined, 'a complete check clears the attempt');
  assert.notEqual(rows[0]!.fmcsa_last_checked, OLD_CHECK);
});

test('repeated failures back off, and a review hold waits 30 days', async () => {
  const [, , , , { failedLookupPatch, readRefreshAttempt }] = await modules;
  let raw: unknown = null;
  const waits: number[] = [];
  for (let i = 0; i < 5; i++) {
    raw = failedLookupPatch({ fmcsa_raw: raw, usdot_number: DOT }, 'source_error', '2026-12-29T00:00:00.000Z').nextRaw;
    waits.push((Date.parse(readRefreshAttempt(raw)!.retryAfter) - Date.parse('2026-12-29T00:00:00.000Z')) / 86_400_000);
  }
  assert.deepEqual(waits, [1, 3, 7, 30, 30]);
  const hold = failedLookupPatch({ fmcsa_raw: null, usdot_number: DOT }, 'inactive_usdot', '2026-12-29T00:00:00.000Z');
  assert.deepEqual(hold.patch, {}, 'only fmcsa_raw is written');
  assert.equal(readRefreshAttempt(hold.nextRaw)!.retryAfter, '2027-01-28T00:00:00.000Z');
});

test('an unknown observation is not logged as a change, and a first observation is not "false" before', async () => {
  const [, , , , , , { detectFieldChanges }] = await modules;
  const before = company({ authority_active: null, out_of_service: null, complaints_last_12m: null, fmcsa_complaints: null }) as never;
  const snapshot = { dotNumber: DOT, allowedToOperate: null, safetyRating: 'Not Rated', complaintsLast12m: null, raw: {} };
  const unknown = detectFieldChanges(before, { ...snapshot, authorityActive: null, outOfService: null } as never, 'h');
  assert.deepEqual(unknown.filter((c) => /authority|service|complaints/.test(c.field)), []);
  const first = detectFieldChanges(before, { ...snapshot, authorityActive: true, outOfService: false } as never, 'h');
  assert.equal(first.find((c) => c.field === 'authority_active')?.oldValue, null);
  assert.equal(first.find((c) => c.field === 'out_of_service')?.oldValue, null);
});

test('a similar name with another USDOT is reported to the reviewer, not applied', async () => {
  api.carrier = { content: null };
  api.names = { content: [{ carrier: { ...CARRIER, dotNumber: 4000001, phyCity: 'MIAMI', phyState: 'FL' } }] };
  const result = await runScheduled([company()]);
  assert.match(result.errors.join('\n'), /held for review\. Similar name on file: ACME MOVING LLC, USDOT 4000001 \(not applied\)/);
});

test('batch dry run reports a hold and writes nothing', async () => {
  api.carrier = { content: null };
  const row = company();
  const before = structuredClone(row);
  const result = await runBatch([row], true);
  assert.equal(result.companiesHeld, 1);
  assert.equal(result.outcomes[0]?.status, 'would_hold');
  assert.equal(result.holds[0]?.reason, 'usdot_not_found');
  assert.deepEqual(row, before);
});

test('no refresh source deletes a company or writes a shipment count or score', () => {
  const dir = join(__dirname);
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))) {
    const source = readFileSync(join(dir, file), 'utf8');
    assert.doesNotMatch(source, /\.delete\(\)/, file);
    assert.doesNotMatch(source, /computeReputationScore|totalPowerUnits[^\n]*\* *50/, file);
    if (file === 'types.ts') continue; // read-side row type
    assert.doesNotMatch(source, /(fmcsa_shipments|reputation_score)\s*:/, file);
  }
  for (const script of ['fmcsa-authority-cleanup.ts', 'remove-unverified-fmcsa-companies.ts']) {
    const source = readFileSync(join(dir, '../../../scripts', script), 'utf8');
    assert.match(source, /if \(!dryRun\) \{\s+throw new Error\('Deleting companies from FMCSA status is disabled/, script);
  }
});
