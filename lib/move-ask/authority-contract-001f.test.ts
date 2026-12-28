/**
 * MOVE-SEO-RELIABILITY-001F, blocker A: Ask reads the same authority contract as the directory.
 *
 * Eight authority fixtures go through executeMoveRequest behind the in-memory adapter and are
 * asserted on the public Ask card (fmcsaStatus, operatingAuthority), the "current carriers"
 * count, and the authority constraint outcome. A stored `authority_active = true` alone never
 * reads as current authority.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { executeMoveRequest } from './execute';
import { fixtureFetch, publishedIdentity } from './r1-fixtures';
import { CANONICAL_SUPABASE_URL } from '../supabase/canonical-project';

async function source<T>(rows: Array<Record<string, unknown>>, run: () => Promise<T>) {
  const prior = { fetch: globalThis.fetch, url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  globalThis.fetch = fixtureFetch(rows).fetcher;
  process.env.NEXT_PUBLIC_SUPABASE_URL = CANONICAL_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-only-noncredential';
  try {
    return await run();
  } finally {
    globalThis.fetch = prior.fetch;
    for (const [key, value] of Object.entries({ NEXT_PUBLIC_SUPABASE_URL: prior.url, SUPABASE_SERVICE_ROLE_KEY: prior.key })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const CHECKED = '2026-12-01T00:00:00.000Z';
const HHG = { cargoCarried: [{ cargoClassDesc: 'Household Goods' }] };

function askRow(n: number, extra: Record<string, unknown>) {
  const usdot = `399000${n}`;
  return {
    ...publishedIdentity,
    id: `f001f-${n}`,
    slug: `f001f-${n}`,
    name: `Fixture ${n} Movers`,
    fmcsa_legal_name: `Fixture ${n} Movers`,
    usdot_number: usdot,
    mc_number: `99000${n}`,
    entity_type: 'CARRIER',
    headquarters: 'NEWARK, NJ',
    authority_active: true,
    fmcsa_last_checked: CHECKED,
    fmcsa_raw: null,
    ...extra,
  };
}

/** expected: 'current' (positive control), 'not_current' (record says no) or 'unknown'. */
const fixtures: Array<{ n: number; label: string; row: Record<string, unknown>; expected: 'current' | 'not_current' | 'unknown' }> = [
  { n: 1, label: 'allowed to operate, no active authority code', expected: 'unknown',
    row: askRow(1, { fmcsa_raw: { dotNumber: 3990001, statusCode: 'A', allowedToOperate: 'Y', ...HHG } }) },
  { n: 2, label: 'failed-lookup timestamp and complaint metadata only', expected: 'unknown',
    row: askRow(2, { fmcsa_raw: null, fmcsa_complaints: 3 }) },
  { n: 3, label: 'failed-lookup raw object without a carrier record', expected: 'unknown',
    row: askRow(3, { fmcsa_raw: { error: 'No carrier found', fetchedAt: CHECKED } }) },
  { n: 4, label: 'raw carrier record for a different USDOT', expected: 'unknown',
    row: askRow(4, { fmcsa_raw: { dotNumber: 3999444, statusCode: 'A', allowedToOperate: 'Y', commonAuthorityStatus: 'A' } }) },
  { n: 5, label: 'matching carrier with inactive authority', expected: 'not_current',
    row: askRow(5, { fmcsa_raw: { dotNumber: 3990005, statusCode: 'A', allowedToOperate: 'Y', commonAuthorityStatus: 'I', contractAuthorityStatus: 'I', brokerAuthorityStatus: 'N' } }) },
  { n: 6, label: 'state-only registration without federal authority', expected: 'unknown',
    row: askRow(6, { name: 'Quillfeather Relocation', fmcsa_legal_name: 'Quillfeather Relocation', usdot_number: '', mc_number: '', entity_type: null, service_scope: 'intrastate', fmcsa_last_checked: null }) },
  { n: 7, label: 'matching carrier with active authority and household goods', expected: 'current',
    row: askRow(7, { fmcsa_raw: { dotNumber: 3990007, statusCode: 'A', allowedToOperate: 'Y', commonAuthorityStatus: 'A', contractAuthorityStatus: 'N', brokerAuthorityStatus: 'N', ...HHG } }) },
  { n: 8, label: 'matching broker-only record with active broker authority', expected: 'current',
    row: askRow(8, { entity_type: 'BROKER', fmcsa_raw: { dotNumber: 3990008, statusCode: 'A', allowedToOperate: 'Y', commonAuthorityStatus: 'N', contractAuthorityStatus: 'N', brokerAuthorityStatus: 'A' } }) },
];

const CURRENT_CLAIM = /Current authority recorded|boolean flag only/;

test('Ask cards: no fixture shows current authority it does not have', async () => {
  await source(fixtures.map((item) => item.row), async () => {
    for (const { n, label, row, expected } of fixtures) {
      const usdot = String(row.usdot_number || '');
      // Fixture 6 has no federal identifier to look up; the in-memory adapter does not serve
      // name search. It is covered by the current-carrier count and list below.
      if (!usdot) continue;
      const q = `USDOT ${usdot}`;
      const result = await executeMoveRequest({ q });
      const card = result.results.find((item) => item.entityId === row.id);
      assert.ok(card, `fixture ${n} (${label}) returns its card for "${q}"`);
      const text = `${card!.fmcsaStatus ?? ''} | ${card!.operatingAuthority ?? ''}`;
      if (expected === 'current') {
        assert.equal(card!.fmcsaStatus, 'Current authority recorded', `fixture ${n}: ${text}`);
        assert.doesNotMatch(card!.operatingAuthority ?? '', /boolean flag only/, `fixture ${n}`);
      } else {
        assert.doesNotMatch(text, CURRENT_CLAIM, `fixture ${n} (${label}): ${text}`);
      }
      if (expected === 'not_current') {
        assert.equal(card!.fmcsaStatus, 'Authority not current in stored evidence', `fixture ${n}`);
      }
    }
  });
});

test('Ask "current carriers" counts and lists only the positive control', async () => {
  await source(fixtures.map((item) => item.row), async () => {
    const counted = await executeMoveRequest({ q: 'How many current household-goods carriers are headquartered in New Jersey?' });
    assert.equal(counted.parsed.query.authorityCurrent, true);
    assert.equal(counted.pagination.total, 1, 'only fixture 7 is a current carrier');
    const listed = await executeMoveRequest({ q: 'current carriers headquartered in New Jersey' });
    assert.deepEqual(listed.results.map((card) => card.entityId), ['f001f-7']);
  });
});

test('Ask authority constraint on an exact identity follows the record, not the flag', async () => {
  await source(fixtures.map((item) => item.row), async () => {
    for (const { n, row, expected } of fixtures) {
      if (!row.usdot_number) continue;
      const result = await executeMoveRequest({ q: `current carrier USDOT ${row.usdot_number}` });
      const constraint = result.parsed.query.constraints?.find((c) => c.field === 'authority');
      if (!constraint) continue;
      if (expected === 'current') assert.notEqual(constraint.outcome, 'CONFLICT', `fixture ${n}`);
      else assert.notEqual(constraint.outcome, 'APPLIED', `fixture ${n}: ${constraint.outcome}`);
    }
  });
});
