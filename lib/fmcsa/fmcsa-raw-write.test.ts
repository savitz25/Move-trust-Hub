import assert from 'node:assert/strict';
import test from 'node:test';
import {
  carryForwardPreservedFmcsaRaw,
  FMCSA_COMPLAINT_EVIDENCE_KEY,
  FMCSA_RAW_WRITE_MAX_ATTEMPTS,
  guardedCompanyFmcsaUpdate,
  guardedSqlFmcsaRawUpdate,
  SAFER_HHG_AUDIT_KEY,
  withoutPreservedFmcsaRawKeys,
} from '@/lib/fmcsa/fmcsa-raw-write.mjs';
import { saferHhgAuditFromRaw } from '@/lib/fmcsa/household-goods-cargo';
import { refreshSingleCompanyFmcsa } from '@/lib/fmcsa/refresh/single-company';
import type { FmcsaCompanyFetchResult } from '@/lib/fmcsa/refresh/fetch-company';

const SHA = 'f536c55911c662a034ad7f5c97605d8d390f033e29155f1c11131eb02cb766d9';
const audit = (usdot = '3624', category = 'authorized_hhg_mover') => ({
  category,
  usdot,
  usdot_status: 'ACTIVE',
  looked_up_at: '2026-12-23T16:40:01-05:00',
  safer_data_as_of: '12/21/2026',
  source_sha256: SHA,
});

// ── In-memory public.companies with PostgREST-style filters ──────────────────
type Row = Record<string, unknown>;

function columnValue(row: Row, column: string): unknown {
  const parts = column.split(/(->>|->)/);
  let value: unknown = row[parts[0]];
  for (let i = 1; i < parts.length; i += 2) {
    const op = parts[i];
    const key = parts[i + 1];
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    value = (value as Row)[key];
    if (value === undefined) return null;
    if (op === '->>') return value === null ? null : typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
  return value === undefined ? null : value;
}

function makeTable(rows: Row[], options?: { trigger?: boolean }) {
  const trigger = options?.trigger !== false;
  let clock = Date.parse('2026-12-27T12:00:00.000Z');
  const tick = () => new Date((clock += 1000)).toISOString();
  const stats = { updates: 0, landed: 0 };

  /** A direct write from "someone else" (backfill SQL, rollback SQL, another refresh). */
  const externalUpdate = (id: string, change: (row: Row) => void) => {
    const row = rows.find((r) => r.id === id)!;
    change(row);
    if (trigger) row.updated_at = tick();
  };

  const client = {
    from(table: string) {
      assert.equal(table, 'companies');
      const state: { op: 'select' | 'update'; patch: Row | null; filters: Array<[string, 'eq' | 'is', unknown]>; limit?: number } = {
        op: 'select',
        patch: null,
        filters: [],
      };
      const matches = (row: Row) =>
        state.filters.every(([col, op, val]) => {
          const v = columnValue(row, col);
          return op === 'is' ? v === null || v === undefined : v === val;
        });
      const run = async () => {
        if (state.op === 'update') {
          stats.updates++;
          const hit = rows.filter(matches);
          for (const row of hit) {
            Object.assign(row, structuredClone(state.patch));
            if (trigger) row.updated_at = tick();
          }
          if (hit.length) stats.landed++;
          return { data: hit.map((r) => ({ id: r.id })), error: null };
        }
        let hit = rows.filter(matches).map((r) => structuredClone(r));
        if (state.limit != null) hit = hit.slice(0, state.limit);
        return { data: hit, error: null };
      };
      const api = {
        select() {
          return api;
        },
        update(patch: Row) {
          state.op = 'update';
          state.patch = patch;
          return api;
        },
        eq(col: string, val: unknown) {
          state.filters.push([col, 'eq', val]);
          return api;
        },
        is(col: string, val: null) {
          state.filters.push([col, 'is', val]);
          return api;
        },
        limit(n: number) {
          state.limit = n;
          return api;
        },
        async maybeSingle() {
          const { data } = await run();
          return { data: (data as Row[])[0] ?? null, error: null };
        },
        then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
          return run().then(resolve, reject);
        },
      };
      return api;
    },
  };
  return { client, rows, externalUpdate, stats };
}

function companyRow(overrides: Row = {}): Row {
  return {
    id: 'co-1',
    slug: 'acme-moving',
    name: 'ACME MOVING LLC',
    headquarters: 'Miami, FL',
    usdot_number: '3624',
    mc_number: null,
    fmcsa_safety_rating: 'Not Rated',
    fmcsa_complaints: 0,
    fmcsa_shipments: 0,
    authority_active: true,
    out_of_service: false,
    complaints_last_12m: 0,
    revocation_date: null,
    data_hash: 'old',
    fmcsa_last_checked: '2026-12-01T00:00:00.000Z',
    fmcsa_raw: { dotNumber: 3624, legalName: 'ACME MOVING LLC', totalPowerUnits: 3 },
    services: ['Full Service'],
    reputation_score: 0,
    overall_rating: 0,
    review_count: 0,
    bbb_rating: 'NR',
    bbb_accredited: false,
    is_verified: false,
    years_in_business: 0,
    entity_type: 'CARRIER',
    updated_at: '2026-12-27T11:00:00.000Z',
    ...overrides,
  };
}

function snapshotFor(dot: string, extra: Row = {}): FmcsaCompanyFetchResult {
  return {
    lookupMethod: 'dot',
    snapshot: {
      dotNumber: dot,
      mcNumber: null,
      legalName: 'ACME MOVING LLC',
      dbaName: null,
      safetyRating: 'Not Rated',
      complaintsLast12m: 1,
      shipments: 0,
      authorityActive: true,
      outOfService: false,
      revocationDate: null,
      allowedToOperate: 'Y',
      commonAuthorityStatus: 'A',
      brokerAuthorityStatus: 'N',
      raw: { dotNumber: Number(dot), legalName: 'ACME MOVING LLC', totalPowerUnits: 4, statusCode: 'A', ...extra },
    },
  } as unknown as FmcsaCompanyFetchResult;
}

async function refresh(table: ReturnType<typeof makeTable>, between: () => void, dot = '3624') {
  return refreshSingleCompanyFmcsa(
    'co-1',
    { force: true },
    {
      supabase: table.client as never,
      fetchCarrier: async () => {
        between();
        return snapshotFor(dot);
      },
      revalidate: () => undefined,
    }
  );
}

// ── carry-forward rules ─────────────────────────────────────────────────────
test('carry-forward: kept only when both values are objects and the USDOT is unchanged', () => {
  const prev = { dotNumber: 3624, [SAFER_HHG_AUDIT_KEY]: audit() };
  const next = { dotNumber: 3624, legalName: 'NEW' };
  const same = { previousUsdot: '3624', nextUsdot: '003624' };
  assert.deepEqual(carryForwardPreservedFmcsaRaw(prev, next, same), { ...next, [SAFER_HHG_AUDIT_KEY]: audit() });
  // USDOT changed: dropped.
  assert.deepEqual(carryForwardPreservedFmcsaRaw(prev, next, { previousUsdot: '3624', nextUsdot: '9999' }), next);
  // New value is not an object: written as is, audit dropped.
  assert.equal(carryForwardPreservedFmcsaRaw(prev, null, same), null);
  assert.deepEqual(carryForwardPreservedFmcsaRaw(prev, ['x'], same), ['x']);
  // Old value is not an object: nothing to carry.
  assert.deepEqual(carryForwardPreservedFmcsaRaw(null, next, same), next);
  assert.deepEqual(carryForwardPreservedFmcsaRaw(['_safer_hhg_audit'], next, same), next);
  // An audit already inside the new value (copied from elsewhere) is never trusted.
  assert.deepEqual(
    carryForwardPreservedFmcsaRaw({ dotNumber: 3624 }, { ...next, [SAFER_HHG_AUDIT_KEY]: audit() }, same),
    next
  );
  // An audit that records another USDOT is not carried.
  assert.deepEqual(carryForwardPreservedFmcsaRaw({ [SAFER_HHG_AUDIT_KEY]: audit('7777') }, next, same), next);
  // No USDOT on either side: cannot verify, dropped.
  assert.deepEqual(carryForwardPreservedFmcsaRaw(prev, next, { previousUsdot: null, nextUsdot: null }), next);
});

test('carry-forward: PR #290 complaint evidence — the writer\'s value wins, the stored one fills a gap', () => {
  const audit = { category: 'authorized_hhg_mover', usdot: '6045' };
  const oldEvidence = { status: 'verified', count: 4, source: 'fmcsa_complaints_api', retrievedAt: '2026-12-26' };
  const newEvidence = { status: 'unavailable', source: 'fmcsa_complaints_api', retrievedAt: '2026-12-27' };
  const stored = { legalName: 'OLD', [SAFER_HHG_AUDIT_KEY]: audit, [FMCSA_COMPLAINT_EVIDENCE_KEY]: oldEvidence };
  const same = { previousUsdot: '6045', nextUsdot: '006045' };

  const withNew = carryForwardPreservedFmcsaRaw(stored, { legalName: 'NEW', [FMCSA_COMPLAINT_EVIDENCE_KEY]: newEvidence }, same);
  assert.deepEqual(withNew, { legalName: 'NEW', [FMCSA_COMPLAINT_EVIDENCE_KEY]: newEvidence, [SAFER_HHG_AUDIT_KEY]: audit });

  const withoutNew = carryForwardPreservedFmcsaRaw(stored, { legalName: 'NEW' }, same);
  assert.deepEqual(withoutNew, { legalName: 'NEW', [SAFER_HHG_AUDIT_KEY]: audit, [FMCSA_COMPLAINT_EVIDENCE_KEY]: oldEvidence });

  // A writer cannot set the audit, even by copying a stored object.
  const forged = carryForwardPreservedFmcsaRaw(stored, { [SAFER_HHG_AUDIT_KEY]: { category: 'x' } }, same) as Record<string, unknown>;
  assert.deepEqual(forged[SAFER_HHG_AUDIT_KEY], audit);

  // USDOT changed: neither stored value is carried; the writer's own evidence stays.
  const moved = { previousUsdot: '6045', nextUsdot: '17632' };
  assert.deepEqual(carryForwardPreservedFmcsaRaw(stored, { legalName: 'NEW' }, moved), { legalName: 'NEW' });
  assert.deepEqual(
    carryForwardPreservedFmcsaRaw(stored, { legalName: 'NEW', [FMCSA_COMPLAINT_EVIDENCE_KEY]: newEvidence }, moved),
    { legalName: 'NEW', [FMCSA_COMPLAINT_EVIDENCE_KEY]: newEvidence }
  );

  // Builders that merge a stored object start from a copy without the metadata keys.
  assert.deepEqual(withoutPreservedFmcsaRawKeys(stored), { legalName: 'OLD' });
  assert.deepEqual(withoutPreservedFmcsaRawKeys(['_safer_hhg_audit']), ['_safer_hhg_audit']);
  assert.equal(withoutPreservedFmcsaRawKeys(null), null);
});

test('reader: an audit is never used for a different USDOT', () => {
  const raw = { [SAFER_HHG_AUDIT_KEY]: audit('3624') };
  assert.equal(saferHhgAuditFromRaw(raw, '003624')?.category, 'authorized_hhg_mover');
  const unverified = { category: 'unverified', outOfService: false, usdot: '3624', lookedUpAt: null, saferDataAsOf: null };
  assert.deepEqual(saferHhgAuditFromRaw(raw, '3625'), unverified);
  assert.deepEqual(saferHhgAuditFromRaw(raw, null), unverified);
  assert.equal(saferHhgAuditFromRaw(raw)?.usdot, '3624');
  assert.equal(saferHhgAuditFromRaw(raw)?.lookedUpAt, '2026-12-23T16:40:01-05:00');
  // Pre-D-8 audits without a usdot still read (matched by the backfill's own USDOT join).
  const { usdot: _drop, ...legacy } = audit('3624');
  assert.equal(saferHhgAuditFromRaw({ [SAFER_HHG_AUDIT_KEY]: legacy }, '3625')?.category, 'authorized_hhg_mover');
});

// ── single-company refresh with a backfill / rollback between its read and write ──
for (const trigger of [true, false]) {
  const label = trigger ? 'updated_at trigger' : 'no trigger (audit fingerprint only)';

  test(`single-company refresh: backfill lands between read and write → audit kept (${label})`, async () => {
    const table = makeTable([companyRow()], { trigger });
    const result = await refresh(table, () =>
      table.externalUpdate('co-1', (row) => {
        row.fmcsa_raw = { ...(row.fmcsa_raw as Row), [SAFER_HHG_AUDIT_KEY]: audit() };
      })
    );
    assert.equal(result.success, true, result.error);
    const raw = table.rows[0].fmcsa_raw as Row;
    assert.equal(raw.totalPowerUnits, 4, 'new FMCSA payload written');
    assert.deepEqual(raw[SAFER_HHG_AUDIT_KEY], audit(), 'audit written by the backfill survives');
    assert.equal(table.stats.updates, 2, 'first compare-and-set missed, reread, second landed');
  });

  test(`single-company refresh: rollback lands between read and write → audit not resurrected (${label})`, async () => {
    const table = makeTable([
      companyRow({ fmcsa_raw: { dotNumber: 3624, legalName: 'ACME MOVING LLC', [SAFER_HHG_AUDIT_KEY]: audit() } }),
    ], { trigger });
    const result = await refresh(table, () =>
      table.externalUpdate('co-1', (row) => {
        const { [SAFER_HHG_AUDIT_KEY]: _gone, ...rest } = row.fmcsa_raw as Row;
        row.fmcsa_raw = rest;
      })
    );
    assert.equal(result.success, true, result.error);
    const raw = table.rows[0].fmcsa_raw as Row;
    assert.equal(raw.totalPowerUnits, 4);
    assert.equal(SAFER_HHG_AUDIT_KEY in raw, false, 'rolled-back audit stays gone');
    assert.equal(table.stats.updates, 2);
  });
}

test('single-company refresh: no race → audit carried forward in one write', async () => {
  const table = makeTable([
    companyRow({ fmcsa_raw: { dotNumber: 3624, [SAFER_HHG_AUDIT_KEY]: audit() } }),
  ]);
  const result = await refresh(table, () => undefined);
  assert.equal(result.success, true, result.error);
  assert.deepEqual((table.rows[0].fmcsa_raw as Row)[SAFER_HHG_AUDIT_KEY], audit());
  assert.equal(table.stats.updates, 1);
});

test('single-company refresh: a lookup that returns another USDOT is rejected, audit and carrier kept', async () => {
  const stored = { dotNumber: 3624, legalName: 'ACME MOVING LLC', [SAFER_HHG_AUDIT_KEY]: audit() };
  const table = makeTable([companyRow({ fmcsa_raw: stored })]);
  const result = await refresh(table, () => undefined, '4000001');
  assert.equal(result.success, false);
  assert.match(result.error ?? '', /returned USDOT 4000001/);
  const row = table.rows[0];
  assert.equal(row.usdot_number, '3624');
  assert.equal(row.data_hash, 'old');
  const raw = row.fmcsa_raw as Row;
  assert.equal(raw.dotNumber, 3624);
  assert.deepEqual(raw[SAFER_HHG_AUDIT_KEY], audit());
  assert.equal((raw[FMCSA_COMPLAINT_EVIDENCE_KEY] as Row).status, 'unavailable');
});

test('single-company refresh: same-USDOT supplemental lists survive, omitted census fields do not', async () => {
  const supplemental = { cargoCarried: [{ cargoClassDesc: 'Household Goods' }] };
  const table = makeTable([
    companyRow({
      fmcsa_raw: { dotNumber: 3624, oosDate: '2019-01-01', _supplemental: supplemental, [SAFER_HHG_AUDIT_KEY]: audit() },
    }),
  ]);
  const result = await refresh(table, () => undefined);
  assert.equal(result.success, true, result.error);
  const raw = table.rows[0].fmcsa_raw as Row;
  assert.deepEqual(raw._supplemental, supplemental);
  assert.equal('oosDate' in raw, false);
  assert.deepEqual(raw[SAFER_HHG_AUDIT_KEY], audit());
});

test('single-company refresh: a retry replans from the fresh row, not the first read', async () => {
  const fresh = { cargoCarried: [{ cargoClassDesc: 'Household Goods' }] };
  const evidence = { status: 'verified', count: 2, source: 'fmcsa_complaints_api', retrievedAt: '2026-12-27T11:30:00.000Z' };
  const table = makeTable([companyRow()]);
  const result = await refresh(table, () =>
    table.externalUpdate('co-1', (row) => {
      row.fmcsa_raw = { ...(row.fmcsa_raw as Row), _supplemental: fresh, [FMCSA_COMPLAINT_EVIDENCE_KEY]: evidence };
    })
  );
  assert.equal(result.success, true, result.error);
  assert.equal(table.stats.updates, 2);
  const raw = table.rows[0].fmcsa_raw as Row;
  assert.deepEqual(raw._supplemental, fresh);
  assert.deepEqual(raw[FMCSA_COMPLAINT_EVIDENCE_KEY], evidence);
  assert.equal(table.rows[0].fmcsa_complaints, 2);
});

test('single-company refresh: a failed lookup racing the backfill keeps the audit', async () => {
  const table = makeTable([companyRow()]);
  const result = await refreshSingleCompanyFmcsa('co-1', { force: true }, {
    supabase: table.client as never,
    fetchCarrier: async () => {
      table.externalUpdate('co-1', (row) => {
        row.fmcsa_raw = { ...(row.fmcsa_raw as Row), [SAFER_HHG_AUDIT_KEY]: audit() };
      });
      return { lookupMethod: 'dot', snapshot: null, error: 'timeout' } as never;
    },
    revalidate: () => undefined,
  });
  assert.equal(result.success, false);
  const raw = table.rows[0].fmcsa_raw as Row;
  assert.deepEqual(raw[SAFER_HHG_AUDIT_KEY], audit());
  assert.equal(raw.legalName, 'ACME MOVING LLC');
  assert.equal((raw[FMCSA_COMPLAINT_EVIDENCE_KEY] as Row).status, 'unavailable');
});

test('carry-forward: when the stored carrier was another USDOT, only an audit naming this USDOT is kept', () => {
  const dots = { previousUsdot: '3624', nextUsdot: '3624', storedCarrierDropped: true };
  const next = { dotNumber: 3624 };
  assert.deepEqual(carryForwardPreservedFmcsaRaw({ dotNumber: 1, [SAFER_HHG_AUDIT_KEY]: audit() }, next, dots), {
    ...next,
    [SAFER_HHG_AUDIT_KEY]: audit(),
  });
  const { usdot: _drop, ...unnamed } = audit();
  assert.deepEqual(carryForwardPreservedFmcsaRaw({ dotNumber: 1, [SAFER_HHG_AUDIT_KEY]: unnamed }, next, dots), next);
});

test('single-company refresh: USDOT changed by someone else between read and write → nothing written', async () => {
  const table = makeTable([companyRow({ fmcsa_raw: { dotNumber: 3624, [SAFER_HHG_AUDIT_KEY]: audit() } })]);
  const before = structuredClone(table.rows[0]);
  const result = await refresh(table, () =>
    table.externalUpdate('co-1', (row) => {
      row.usdot_number = '5550001';
    })
  );
  assert.equal(result.success, false);
  assert.match(result.error ?? '', /USDOT changed/);
  assert.deepEqual(table.rows[0].fmcsa_raw, before.fmcsa_raw);
  assert.equal(table.stats.landed, 0);
});

test('guarded write: row keeps changing → fails safely after the retry limit, nothing written', async () => {
  const table = makeTable([companyRow()]);
  let n = 0;
  const result = await guardedCompanyFmcsaUpdate({
    client: table.client,
    companyId: 'co-1',
    initialRow: structuredClone(table.rows[0]) as never,
    buildPatch: () => {
      // Another writer changes the row before every attempt lands.
      table.externalUpdate('co-1', (row) => {
        row.fmcsa_raw = { ...(row.fmcsa_raw as Row), churn: ++n };
      });
      return { patch: { data_hash: 'new' }, nextRaw: { dotNumber: 3624 } };
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 'conflict');
  assert.equal(result.attempts, FMCSA_RAW_WRITE_MAX_ATTEMPTS);
  assert.equal(table.stats.landed, 0);
  assert.equal(table.rows[0].data_hash, 'old');
});

test('guarded write refuses fmcsa_raw inside the patch', async () => {
  const table = makeTable([companyRow()]);
  await assert.rejects(
    guardedCompanyFmcsaUpdate({
      client: table.client,
      companyId: 'co-1',
      initialRow: table.rows[0] as never,
      buildPatch: () => ({ patch: { fmcsa_raw: {} } }),
    }),
    /nextRaw/
  );
});

test('SQL guarded write: compares the full stored value and retries on change', async () => {
  const stored: Row = { id: 'co-1', usdot_number: '3624', fmcsa_raw: { dotNumber: 1, [SAFER_HHG_AUDIT_KEY]: audit() } };
  let changedOnce = false;
  const client = {
    async query(text: string, params: unknown[] = []) {
      if (text.startsWith('UPDATE')) {
        const [, next, expectedRaw, expectedDot] = params as [string, string | null, string | null, string | null];
        if (!changedOnce) {
          changedOnce = true; // a backfill commits just before our first UPDATE
          stored.fmcsa_raw = { ...(stored.fmcsa_raw as Row), extra: true };
        }
        const same = JSON.stringify(stored.fmcsa_raw) === expectedRaw && stored.usdot_number === expectedDot;
        if (!same) return { rowCount: 0, rows: [] };
        stored.fmcsa_raw = next === null ? null : JSON.parse(next);
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 1, rows: [structuredClone(stored)] };
    },
  };
  const result = await guardedSqlFmcsaRawUpdate({
    client,
    companyId: 'co-1',
    initialRow: { usdot_number: '3624', fmcsa_raw: { dotNumber: 1, [SAFER_HHG_AUDIT_KEY]: audit() } },
    nextRawFor: () => null,
  });
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 2);
  assert.equal(stored.fmcsa_raw, null, 'cleared to NULL: a non-object value carries nothing');
});
