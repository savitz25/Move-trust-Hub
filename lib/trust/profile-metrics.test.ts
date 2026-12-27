import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatComplaintEvidenceLabel,
  getComplaintEvidence,
  NORMALIZED_COMPLAINT_RATE_UNAVAILABLE_NOTE,
} from '@/lib/trust/profile-metrics';

test('getComplaintEvidence: no FMCSA identity -> no_record, never a fabricated 0', () => {
  const e = getComplaintEvidence({ fmcsaComplaints: 0, usdotNumber: '', fmcsaLastChecked: null });
  assert.equal(e.status, 'no_record');
  assert.equal(formatComplaintEvidenceLabel(e), 'No FMCSA complaint record on file');
});

test('getComplaintEvidence: a census complaint field shows the count', () => {
  const one = getComplaintEvidence({
    fmcsaComplaints: 1,
    usdotNumber: '123456',
    fmcsaLastChecked: null,
    fmcsaRaw: { complaintCount: 1 },
  });
  assert.deepEqual(one, { status: 'recorded', complaints: 1 });
  assert.equal(formatComplaintEvidenceLabel(one), '1 complaint recorded');

  const many = getComplaintEvidence({
    fmcsaComplaints: 187,
    usdotNumber: '76235',
    fmcsaLastChecked: '2026-07-21',
    fmcsaRaw: { totalComplaints: 187 },
  });
  assert.deepEqual(many, { status: 'recorded', complaints: 187 });
  assert.equal(formatComplaintEvidenceLabel(many), '187 complaints recorded');
});

test('getComplaintEvidence: catalog or column numbers without a complaint field are not a count', () => {
  for (const complaints of [0, 51, 121, 214, 163]) {
    const evidence = getComplaintEvidence({
      fmcsaComplaints: complaints,
      fmcsaComplaintsRecorded: complaints !== 0,
      usdotNumber: '70851',
      fmcsaLastChecked: '2026-11-26',
      fmcsaRaw: { dotNumber: 70851, totalPowerUnits: 1333, statusCode: 'A' },
    });
    assert.equal(evidence.status, 'not_available', String(complaints));
  }
  const noRaw = getComplaintEvidence({
    fmcsaComplaints: 0,
    usdotNumber: '',
    fmcsaLastChecked: '2026-01-01',
  });
  assert.equal(noRaw.status, 'not_available');
  const verifiedZero = getComplaintEvidence({
    fmcsaComplaints: 0,
    usdotNumber: '70851',
    fmcsaLastChecked: '2026-11-26',
    fmcsaRaw: { complaintCount: 0 },
  });
  assert.deepEqual(verifiedZero, { status: 'recorded', complaints: 0 });
});

test('MOVE-PROFILE-V3-001D: no code path derives a normalized rate from fmcsaShipments any more', () => {
  // Regression guard for the fail-closed decision. Everything past the
  // documented warning comment (which explains the retired formula by
  // name, for future readers) must contain no live rate computation.
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.resolve(__dirname, 'profile-metrics.ts'), 'utf8');
  const afterCommentBlock = source.slice(source.indexOf('export type ComplaintEvidence'));
  assert.ok(
    !/fmcsaShipments/.test(afterCommentBlock),
    'live code (past the explanatory comment) must never read fmcsaShipments again'
  );
  assert.ok(!source.includes('formatComplaintRatio'), 'the retired per-1000 rate formatter must not be reintroduced');
  assert.ok(!source.includes('MIN_SHIPMENTS_FOR_NORMALIZED_COMPLAINT_RATE'), 'the retired shipment threshold must not be reintroduced');
  assert.ok(!source.includes('ratioPer1000'), 'the retired rate field must not be reintroduced');
});

test('NORMALIZED_COMPLAINT_RATE_UNAVAILABLE_NOTE explicitly says the denominator is unverified', () => {
  assert.match(NORMALIZED_COMPLAINT_RATE_UNAVAILABLE_NOTE, /verified shipment denominator/i);
  assert.match(NORMALIZED_COMPLAINT_RATE_UNAVAILABLE_NOTE, /unavailable/i);
});
