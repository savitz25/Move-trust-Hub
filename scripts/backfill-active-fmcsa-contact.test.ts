import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFmcsaComplaintEvidence } from '@/lib/fmcsa/complaint-evidence';
import { planActiveContactRaw } from './backfill-active-fmcsa-contact.mjs';

const stored = {
  dotNumber: '9001001',
  legalName: 'Stored Carrier',
  allowedToOperate: 'Y',
  commonAuthorityStatus: 'A',
  oosDate: '2019-04-01',
  censusNote: 'kept',
  _supplemental: {
    cargoCarried: [{ cargoClassDesc: 'Household Goods' }],
    authority: [{ authority: 'Common' }],
  },
  _safer_hhg_audit: { householdGoods: true },
  _fmcsaComplaintEvidence: {
    status: 'verified',
    count: 0,
    source: 'fmcsa_complaints_api',
    retrievedAt: '2026-12-26T12:00:00.000Z',
  },
};

test('a fresh contact backfill replaces omitted carrier fields and keeps same-USDOT metadata', () => {
  const fetched = {
    dotNumber: 'USDOT 9001001',
    legalName: 'Fresh Carrier',
    allowedToOperate: 'Y',
    phyStreet: '1 Main',
  };
  const planned = planActiveContactRaw(stored, fetched, '9001001', true);
  assert.equal(planned.replaced, true);
  assert.equal(planned.rejected, false);
  const raw = planned.fmcsa_raw as Record<string, unknown>;
  assert.equal(raw.legalName, 'Fresh Carrier');
  assert.equal(Object.hasOwn(raw, 'commonAuthorityStatus'), false);
  assert.equal(Object.hasOwn(raw, 'oosDate'), false);
  assert.equal(Object.hasOwn(raw, 'censusNote'), false);
  assert.deepEqual(raw._supplemental, stored._supplemental);
  assert.deepEqual(raw._safer_hhg_audit, { householdGoods: true });
  assert.equal(readFmcsaComplaintEvidence(raw)?.count, 0);
  assert.equal(planned.complaintCount, 0);
});

test('a dry run or stored fallback does not replace the stored FMCSA object', () => {
  const planned = planActiveContactRaw(stored, stored, '9001001', false);
  assert.equal(planned.replaced, false);
  assert.equal(planned.rejected, false);
  assert.equal(planned.fmcsa_raw, stored);
  assert.equal((planned.fmcsa_raw as Record<string, unknown>).commonAuthorityStatus, 'A');
  assert.equal((planned.fmcsa_raw as Record<string, unknown>).oosDate, '2019-04-01');
});

test('plain node can import the contact backfill module without running it', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const result = spawnSync(
    process.execPath,
    [
      '--experimental-strip-types',
      '--input-type=module',
      '-e',
      "const mod = await import('./scripts/backfill-active-fmcsa-contact.mjs'); if (typeof mod.planActiveContactRaw !== 'function') throw new Error('planActiveContactRaw was not exported');",
    ],
    { cwd: root, encoding: 'utf8' }
  );
  assert.equal(result.status, 0, `${result.stderr ?? ''}\n${result.stdout ?? ''}`);
  assert.equal(result.stdout ?? '', '');
  assert.doesNotMatch(result.stderr ?? '', /ERR_MODULE_NOT_FOUND/);
});

test('a fetched carrier for a different USDOT is not written', () => {
  const planned = planActiveContactRaw(
    stored,
    { dotNumber: '1111111', legalName: 'Other', allowedToOperate: 'Y' },
    '9001001',
    true
  );
  assert.equal(planned.rejected, true);
  assert.equal(planned.replaced, false);
  assert.equal(planned.fmcsa_raw, stored);
});
