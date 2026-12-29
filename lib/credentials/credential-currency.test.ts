import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { credentialStatusLabel, resolveCredentialCurrency } from './credential-currency';

const NOW = new Date('2026-12-29T17:00:00Z');
const READ = '2026-08-21T17:36:35.678Z';

function resolve(
  over: { storedStatus?: string | null; expirationDate?: string | null; sourceCheckedAt?: string | null } = {},
  now = NOW,
) {
  return resolveCredentialCurrency(
    {
      storedStatus: 'LICENSED',
      inForceStatuses: ['LICENSED', 'ACTIVE'],
      expirationDate: '2027-05-31',
      sourceCheckedAt: READ,
      ...over,
    },
    now,
  );
}

describe('credential currency', () => {
  it('current only with an in-force status, an unexpired date and a source read date', () => {
    assert.equal(resolve().currency, 'current');
    assert.equal(resolve({ storedStatus: 'active' }).currency, 'current');
    assert.equal(resolve({ expirationDate: null }).currency, 'unknown');
    assert.equal(resolve({ sourceCheckedAt: null }).currency, 'unknown');
    assert.equal(resolve({ storedStatus: null }).currency, 'unknown');
    assert.equal(resolve({ storedStatus: 'UNKNOWN' }).currency, 'unknown');
  });

  it('expired before the source was read → expired', () => {
    assert.equal(resolve({ expirationDate: '2025-05-31' }).currency, 'expired');
    assert.equal(resolve({ storedStatus: 'expired', expirationDate: null }).currency, 'expired');
    assert.equal(resolve({ expirationDate: '2026-10-01', sourceCheckedAt: null }).currency, 'expired');
    assert.equal(resolve({ storedStatus: null, expirationDate: '2025-05-31' }).currency, 'expired');
  });

  it('expired after the source was read → renewal verification required', () => {
    assert.equal(resolve({ expirationDate: '2026-10-01' }).currency, 'renewal_verification_required');
    // Read on the last day of the term: it was still in force that day.
    assert.equal(resolve({ expirationDate: '2026-08-21' }).currency, 'renewal_verification_required');
  });

  it('an adverse source status is never current, expired term or not', () => {
    assert.equal(resolve({ storedStatus: 'SUSPEND' }).currency, 'not_in_force');
    assert.equal(resolve({ storedStatus: 'revoked', expirationDate: '2025-01-01' }).currency, 'not_in_force');
    assert.match(credentialStatusLabel(resolve({ storedStatus: 'SUSPEND' }), 'Permit', 'SUSPEND'), /SUSPEND/);
  });

  it('holds through the expiration date in Florida, not UTC', () => {
    const over = { expirationDate: '2026-12-28' };
    // 11:30 pm on Dec 28 in Florida is already Dec 29 in UTC.
    assert.equal(resolve(over, new Date('2026-12-29T04:30:00Z')).currency, 'current');
    assert.equal(resolve(over, new Date('2026-12-29T05:30:00Z')).currency, 'renewal_verification_required');
  });

  it('keeps the recorded calendar date from a source timestamp and rejects bad dates', () => {
    assert.equal(resolve({ expirationDate: '2027-05-31T04:00:00' }).expirationDate, '2027-05-31');
    assert.equal(resolve({ expirationDate: '2027-05-31T00:00:00+00:00' }).expirationDate, '2027-05-31');
    assert.equal(resolve({ expirationDate: '2027-02-31' }).currency, 'unknown');
    assert.equal(resolve({ expirationDate: '05/31/27' }).currency, 'unknown');
  });

  it('no label but the current one says current, and none says active', () => {
    const cases = [
      resolve(),
      resolve({ expirationDate: '2025-05-31' }),
      resolve({ expirationDate: '2026-10-01' }),
      resolve({ expirationDate: null }),
    ];
    const labels = cases.map((c) => credentialStatusLabel(c, 'Permit'));
    assert.deepEqual(labels, [
      'Permit current as of last source check',
      'Permit expired May 31, 2025',
      'Recorded term ended October 1, 2026. Renewal needs verification',
      'Permit status not confirmed',
    ]);
    for (const label of labels) assert.doesNotMatch(label, /\bactive\b/i);
  });
});
