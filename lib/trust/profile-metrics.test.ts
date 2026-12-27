import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  unavailableComplaintEvidence,
  verifiedComplaintEvidence,
} from '@/lib/fmcsa/complaint-evidence';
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

test('getComplaintEvidence: a verified complaints-API count is recorded, including zero', () => {
  const retrievedAt = '2026-12-27T15:00:00.000Z';
  const positive = getComplaintEvidence({
    fmcsaComplaints: 4,
    usdotNumber: '123456',
    fmcsaLastChecked: '2026-12-27',
    fmcsaRaw: {
      complaintCount: 9,
      totalPowerUnits: 40,
      _fmcsaComplaintEvidence: verifiedComplaintEvidence(4, retrievedAt),
    },
  });
  assert.deepEqual(positive, {
    status: 'recorded',
    complaints: 4,
    retrievedAt,
    latestCheckFailed: false,
  });
  assert.equal(formatComplaintEvidenceLabel(positive), '4 complaints recorded on Dec 27, 2026');

  const verifiedZero = getComplaintEvidence({
    fmcsaComplaints: 0,
    usdotNumber: '70851',
    fmcsaLastChecked: '2026-11-26',
    fmcsaRaw: {
      complaintCount: 12,
      _fmcsaComplaintEvidence: verifiedComplaintEvidence(0, retrievedAt),
    },
  });
  assert.deepEqual(verifiedZero, {
    status: 'recorded',
    complaints: 0,
    retrievedAt,
    latestCheckFailed: false,
  });
  assert.equal(formatComplaintEvidenceLabel(verifiedZero), '0 complaints recorded on Dec 27, 2026');
});

test('getComplaintEvidence: a failed check keeps the previous count and its original date', () => {
  const earlier = '2026-12-26T12:00:00.000Z';
  const later = '2026-12-27T18:30:00.000Z';
  const retained = getComplaintEvidence({
    fmcsaComplaints: 4,
    usdotNumber: '123456',
    fmcsaLastChecked: later,
    fmcsaRaw: {
      complaintCount: 0,
      _fmcsaComplaintEvidence: verifiedComplaintEvidence(4, earlier),
      _fmcsaComplaintCheckFailure: { source: 'fmcsa_complaints_api', retrievedAt: later },
    },
  });
  assert.deepEqual(retained, {
    status: 'recorded',
    complaints: 4,
    retrievedAt: earlier,
    latestCheckFailed: true,
  });
  assert.equal(
    formatComplaintEvidenceLabel(retained),
    '4 complaints recorded on Dec 26, 2026. The latest check failed.'
  );

  const fromDirectory = getComplaintEvidence({
    fmcsaComplaints: 0,
    usdotNumber: '123456',
    fmcsaLastChecked: later,
    complaintEvidence: {
      count: 0,
      source: 'fmcsa_complaints_api',
      retrievedAt: earlier,
      failedCheck: true,
    },
  });
  assert.equal(fromDirectory.status, 'recorded');
  assert.equal(
    formatComplaintEvidenceLabel(fromDirectory),
    '0 complaints recorded on Dec 26, 2026. The latest check failed.'
  );
});

test('getComplaintEvidence: default zero, bare census keys, and catalog numbers are not a count', () => {
  const censusOnly = getComplaintEvidence({
    fmcsaComplaints: 1,
    usdotNumber: '123456',
    fmcsaLastChecked: null,
    fmcsaRaw: { complaintCount: 1, totalComplaints: 187 },
  });
  assert.equal(censusOnly.status, 'not_available');

  const failedLookup = getComplaintEvidence({
    fmcsaComplaints: 0,
    usdotNumber: '76235',
    fmcsaLastChecked: '2026-12-27',
    fmcsaRaw: {
      complaintCount: 0,
      _fmcsaComplaintEvidence: unavailableComplaintEvidence('2026-12-27T15:00:00.000Z'),
    },
  });
  assert.equal(failedLookup.status, 'not_available');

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
