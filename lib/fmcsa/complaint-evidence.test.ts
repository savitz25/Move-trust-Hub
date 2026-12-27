import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readFmcsaComplaintEvidence,
  mergeComplaintEvidence,
  unavailableComplaintEvidence,
  verifiedComplaintCount,
  verifiedComplaintEvidence,
  withVerifiedComplaintColumns,
} from './complaint-evidence';

const retrievedAt = '2026-12-27T15:00:00.000Z';

test('a verified count is stored, including zero, and a failed lookup is not written as zero', () => {
  const verifiedZero = withVerifiedComplaintColumns(
    { fmcsa_legal_name: 'Example' } as Record<string, unknown>,
    { complaintEvidence: verifiedComplaintEvidence(0, retrievedAt) }
  );
  assert.equal(verifiedZero.fmcsa_complaints, 0);
  assert.equal(verifiedZero.complaints_last_12m, 0);

  const verifiedPositive = withVerifiedComplaintColumns(
    {} as Record<string, unknown>,
    { complaintEvidence: verifiedComplaintEvidence(4, retrievedAt) }
  );
  assert.equal(verifiedPositive.fmcsa_complaints, 4);

  const failed = withVerifiedComplaintColumns(
    { fmcsa_legal_name: 'Keep' },
    {
      complaintEvidence: unavailableComplaintEvidence(retrievedAt),
      raw: { complaintCount: 0, totalComplaints: 187 },
    }
  );
  assert.equal(Object.hasOwn(failed, 'fmcsa_complaints'), false);
  assert.equal(Object.hasOwn(failed, 'complaints_last_12m'), false);
  assert.equal(verifiedComplaintCount({ complaintEvidence: unavailableComplaintEvidence(retrievedAt) }), null);
});

test('complaint evidence keeps other census fields and wins over a conflicting census key', () => {
  const merged = mergeComplaintEvidence(
    { totalPowerUnits: 40, complaintCount: 99, _safer_hhg_audit: { kept: true } },
    verifiedComplaintEvidence(4, retrievedAt)
  );
  assert.equal(merged.totalPowerUnits, 40);
  assert.equal(merged.complaintCount, 99);
  assert.deepEqual(merged._safer_hhg_audit, { kept: true });
  assert.equal(verifiedComplaintCount({ raw: merged }), 4);
  assert.equal(readFmcsaComplaintEvidence({ complaintCount: 0 }), null);
  assert.equal(readFmcsaComplaintEvidence({ totalComplaints: 214 }), null);
});
