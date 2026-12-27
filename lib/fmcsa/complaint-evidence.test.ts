import assert from 'node:assert/strict';
import test from 'node:test';
import { complaintCountFromApiPayload } from '@/lib/fmcsa/refresh/fetch-carrier-core';
import { computeFmcsaDataHash } from '@/lib/fmcsa/refresh/hash';
import type { FmcsaCarrierSnapshot } from '@/lib/fmcsa/refresh/types';
import {
  complaintEvidencePersistPatch,
  directoryComplaintEvidence,
  fmcsaRawWithComplaintEvidence,
  isFullFmcsaCarrierRecord,
  mergeStoredFmcsaRaw,
  planFmcsaRawWrite,
  planSnapshotRaw,
  readFmcsaComplaintCheckFailure,
  readFmcsaComplaintEvidence,
  recordCarrierLookupFailure,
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

const earlier = '2026-12-26T12:00:00.000Z';
const later = '2026-12-27T18:30:00.000Z';
const saferAudit = { householdGoods: true, retrievedAt: '2026-12-27' };

function censusCarrier(): Record<string, unknown> {
  return {
    legalName: 'American Van Lines',
    allowedToOperate: 'Y',
    dotNumber: '614506',
    totalPowerUnits: 40,
    complaintCount: 99,
  };
}

function snapshotFor(
  complaintsLast12m: number | null,
  evidence?: ReturnType<typeof verifiedComplaintEvidence>
): FmcsaCarrierSnapshot {
  const carrier = censusCarrier();
  return {
    dotNumber: '614506',
    mcNumber: '214000',
    legalName: 'American Van Lines',
    allowedToOperate: true,
    authorityActive: true,
    outOfService: false,
    safetyRating: 'Satisfactory',
    complaintsLast12m,
    ...(evidence ? { complaintEvidence: evidence } : {}),
    shipments: 2000,
    revocationDate: null,
    commonAuthorityStatus: 'A',
    brokerAuthorityStatus: 'N',
    raw: evidence ? mergeComplaintEvidence(carrier, evidence) : carrier,
  };
}

function storedCensus(): Record<string, unknown> {
  return {
    totalPowerUnits: 11,
    complaintCount: 4,
    censusNote: 'kept',
    commonAuthorityStatus: 'A',
    oosDate: '2020-01-02',
    _lookupMeta: { method: 'name_search', matchedDot: '614506' },
    _safer_hhg_audit: { ...saferAudit },
  };
}

function assertOtherRawKeys(raw: Record<string, unknown>, stored: Record<string, unknown>) {
  assert.equal(Object.hasOwn(raw, 'censusNote'), false);
  assert.deepEqual(raw._safer_hhg_audit, stored._safer_hhg_audit);
  assert.deepEqual(raw._lookupMeta, stored._lookupMeta);
  assert.equal(raw.totalPowerUnits, 40);
  assert.equal(raw.complaintCount, 99);
  assert.equal(raw.legalName, 'American Van Lines');
  assert.equal(Object.hasOwn(raw, 'commonAuthorityStatus'), false);
  assert.equal(Object.hasOwn(raw, 'oosDate'), false);
}

test('an unchanged complaint count still saves evidence when the stored row has none', () => {
  const stored = storedCensus();
  const incoming = snapshotFor(4, verifiedComplaintEvidence(4, later));
  const alreadyHashed = snapshotFor(4);
  assert.equal(computeFmcsaDataHash(incoming), computeFmcsaDataHash(alreadyHashed));

  const patch = complaintEvidencePersistPatch(stored, incoming);
  assert.ok(patch);
  const raw = patch.fmcsa_raw as Record<string, unknown>;
  assert.deepEqual(readFmcsaComplaintEvidence(raw), verifiedComplaintEvidence(4, later));
  assert.equal(patch.fmcsa_complaints, 4);
  assert.equal(patch.complaints_last_12m, 4);
  assertOtherRawKeys(raw, stored);

  const zeroStored = storedCensus();
  const zeroIncoming = snapshotFor(0, verifiedComplaintEvidence(0, later));
  assert.equal(computeFmcsaDataHash(zeroIncoming), computeFmcsaDataHash(snapshotFor(0)));
  const zeroPatch = complaintEvidencePersistPatch(zeroStored, zeroIncoming);
  assert.ok(zeroPatch);
  assert.deepEqual(
    readFmcsaComplaintEvidence(zeroPatch.fmcsa_raw),
    verifiedComplaintEvidence(0, later)
  );
  assert.equal(zeroPatch.fmcsa_complaints, 0);
  assert.equal(zeroPatch.complaints_last_12m, 0);
  assertOtherRawKeys(zeroPatch.fmcsa_raw as Record<string, unknown>, zeroStored);
});

test('a successful lookup saves the new retrieval time even when the verified count is unchanged', () => {
  const stored = {
    ...storedCensus(),
    _fmcsaComplaintEvidence: verifiedComplaintEvidence(0, earlier),
    _fmcsaComplaintCheckFailure: { source: 'fmcsa_complaints_api', retrievedAt: '2026-12-26T18:00:00.000Z' },
  };
  const incoming = snapshotFor(0, verifiedComplaintEvidence(0, later));
  const alreadyHashed = snapshotFor(0, verifiedComplaintEvidence(0, earlier));
  assert.equal(computeFmcsaDataHash(incoming), computeFmcsaDataHash(alreadyHashed));
  const patch = complaintEvidencePersistPatch(stored, incoming);
  assert.ok(patch);
  const raw = patch.fmcsa_raw as Record<string, unknown>;
  assert.deepEqual(readFmcsaComplaintEvidence(raw), verifiedComplaintEvidence(0, later));
  assert.equal(readFmcsaComplaintCheckFailure(raw), null);
  assert.equal(patch.fmcsa_complaints, 0);
  assert.equal(patch.complaints_last_12m, 0);
  assertOtherRawKeys(raw, stored);
  assert.equal(readFmcsaComplaintEvidence(stored)?.retrievedAt, earlier);

  const sameTime = complaintEvidencePersistPatch(
    raw,
    snapshotFor(0, verifiedComplaintEvidence(0, later))
  );
  assert.equal(sameTime, null);
});

test('a failed lookup is saved as unavailable and a repeat is left alone', () => {
  const missing = storedCensus();
  const firstFailure = snapshotFor(null, unavailableComplaintEvidence(later));
  assert.equal(computeFmcsaDataHash(firstFailure), computeFmcsaDataHash(snapshotFor(null)));
  const firstPatch = complaintEvidencePersistPatch(missing, firstFailure);
  assert.ok(firstPatch);
  assert.deepEqual(
    readFmcsaComplaintEvidence(firstPatch.fmcsa_raw),
    unavailableComplaintEvidence(later)
  );
  assert.equal(Object.hasOwn(firstPatch, 'fmcsa_complaints'), false);
  assert.equal(Object.hasOwn(firstPatch, 'complaints_last_12m'), false);
  assertOtherRawKeys(firstPatch.fmcsa_raw as Record<string, unknown>, missing);

  const stored = {
    ...storedCensus(),
    _fmcsaComplaintEvidence: verifiedComplaintEvidence(4, earlier),
  };
  const incoming = snapshotFor(null, unavailableComplaintEvidence(later));
  assert.notEqual(computeFmcsaDataHash(incoming), computeFmcsaDataHash(snapshotFor(4, verifiedComplaintEvidence(4, earlier))));

  const patch = complaintEvidencePersistPatch(stored, incoming);
  assert.ok(patch);
  const raw = patch.fmcsa_raw as Record<string, unknown>;
  assert.deepEqual(readFmcsaComplaintEvidence(raw), verifiedComplaintEvidence(4, earlier));
  assert.deepEqual(readFmcsaComplaintCheckFailure(raw), {
    source: 'fmcsa_complaints_api',
    retrievedAt: later,
  });
  assert.equal(Object.hasOwn(patch, 'fmcsa_complaints'), false);
  assert.equal(Object.hasOwn(patch, 'complaints_last_12m'), false);
  assertOtherRawKeys(raw, stored);
  assert.equal(readFmcsaComplaintEvidence(stored)?.retrievedAt, earlier);

  const zeroRetained = complaintEvidencePersistPatch(
    {
      ...storedCensus(),
      _fmcsaComplaintEvidence: verifiedComplaintEvidence(0, earlier),
    },
    snapshotFor(null, unavailableComplaintEvidence(later))
  );
  assert.ok(zeroRetained);
  assert.deepEqual(
    readFmcsaComplaintEvidence(zeroRetained.fmcsa_raw),
    verifiedComplaintEvidence(0, earlier)
  );
  assert.equal(readFmcsaComplaintCheckFailure(zeroRetained.fmcsa_raw)?.retrievedAt, later);
  assert.equal(Object.hasOwn(zeroRetained, 'fmcsa_complaints'), false);

  const unavailableStored = {
    ...storedCensus(),
    _fmcsaComplaintEvidence: unavailableComplaintEvidence(earlier),
  };
  const repeat = snapshotFor(null, unavailableComplaintEvidence(later));
  assert.equal(
    computeFmcsaDataHash(repeat),
    computeFmcsaDataHash(snapshotFor(null, unavailableComplaintEvidence(earlier)))
  );
  const repeatPatch = complaintEvidencePersistPatch(unavailableStored, repeat);
  assert.ok(repeatPatch);
  assert.deepEqual(
    readFmcsaComplaintEvidence(repeatPatch.fmcsa_raw),
    unavailableComplaintEvidence(later)
  );
  assert.equal(Object.hasOwn(repeatPatch, 'fmcsa_complaints'), false);
  assert.equal(readFmcsaComplaintEvidence(unavailableStored)?.retrievedAt, earlier);
});

test('recovery after a failed lookup saves the verified count, including zero', () => {
  const stored = {
    ...storedCensus(),
    _fmcsaComplaintEvidence: unavailableComplaintEvidence(earlier),
  };
  const incoming = snapshotFor(0, verifiedComplaintEvidence(0, later));
  const patch = complaintEvidencePersistPatch(stored, incoming);
  assert.ok(patch);
  const raw = patch.fmcsa_raw as Record<string, unknown>;
  assert.deepEqual(readFmcsaComplaintEvidence(raw), verifiedComplaintEvidence(0, later));
  assert.equal(patch.fmcsa_complaints, 0);
  assert.equal(patch.complaints_last_12m, 0);
  assertOtherRawKeys(raw, stored);

  const positive = complaintEvidencePersistPatch(stored, snapshotFor(4, verifiedComplaintEvidence(4, later)));
  assert.ok(positive);
  assert.deepEqual(
    readFmcsaComplaintEvidence(positive.fmcsa_raw),
    verifiedComplaintEvidence(4, later)
  );
  assert.equal(positive.fmcsa_complaints, 4);
  assert.equal(positive.complaints_last_12m, 4);
  assertOtherRawKeys(positive.fmcsa_raw as Record<string, unknown>, stored);
});

test('refresh merges keep stored fmcsa_raw keys the new census object does not have', () => {
  const stored = storedCensus();
  const verified = snapshotFor(4, verifiedComplaintEvidence(4, later));
  const merged = fmcsaRawWithComplaintEvidence(stored, verified);
  assert.deepEqual(readFmcsaComplaintEvidence(merged), verifiedComplaintEvidence(4, later));
  assertOtherRawKeys(merged, stored);
  assert.equal(Object.hasOwn(verified.raw, '_safer_hhg_audit'), false);

  const failed = fmcsaRawWithComplaintEvidence(
    {
      ...stored,
      _fmcsaComplaintEvidence: verifiedComplaintEvidence(4, earlier),
    },
    snapshotFor(null, unavailableComplaintEvidence(later))
  );
  assert.deepEqual(readFmcsaComplaintEvidence(failed), verifiedComplaintEvidence(4, earlier));
  assert.equal(readFmcsaComplaintCheckFailure(failed)?.retrievedAt, later);
  assertOtherRawKeys(failed, stored);
  assert.deepEqual(directoryComplaintEvidence(failed), {
    count: 4,
    source: 'fmcsa_complaints_api',
    retrievedAt: earlier,
    failedCheck: true,
  });
});

test('publishing keeps stored complaint evidence unless the writer supplies a newer verified count', () => {
  const stored = {
    ...storedCensus(),
    _fmcsaComplaintEvidence: verifiedComplaintEvidence(4, later),
    _fmcsaComplaintCheckFailure: { source: 'fmcsa_complaints_api', retrievedAt: '2026-12-27T20:00:00.000Z' },
  };
  const censusOnly = { legalName: 'American Van Lines', totalPowerUnits: 40, complaintCount: 99 };
  const kept = mergeStoredFmcsaRaw(stored, censusOnly);
  assert.ok(kept);
  assert.deepEqual(readFmcsaComplaintEvidence(kept), verifiedComplaintEvidence(4, later));
  assert.equal(readFmcsaComplaintCheckFailure(kept)?.retrievedAt, '2026-12-27T20:00:00.000Z');
  assert.deepEqual(kept._safer_hhg_audit, saferAudit);
  assert.equal(kept.censusNote, 'kept');
  assert.equal(kept.commonAuthorityStatus, 'A');
  assert.equal(kept.oosDate, '2020-01-02');

  const older = mergeStoredFmcsaRaw(stored, {
    ...censusOnly,
    _fmcsaComplaintEvidence: verifiedComplaintEvidence(1, earlier),
  });
  assert.ok(older);
  assert.deepEqual(readFmcsaComplaintEvidence(older), verifiedComplaintEvidence(4, later));

  const newer = mergeStoredFmcsaRaw(stored, {
    ...censusOnly,
    _fmcsaComplaintEvidence: verifiedComplaintEvidence(2, '2026-12-28T00:00:00.000Z'),
  });
  assert.ok(newer);
  assert.deepEqual(
    readFmcsaComplaintEvidence(newer),
    verifiedComplaintEvidence(2, '2026-12-28T00:00:00.000Z')
  );
  assert.equal(readFmcsaComplaintCheckFailure(newer), null);
  assert.deepEqual(newer._safer_hhg_audit, saferAudit);

  const untouched = mergeStoredFmcsaRaw(stored, null);
  assert.deepEqual(untouched, stored);
});

test('a complaints array entry without a valid count makes the lookup unavailable', () => {
  assert.equal(complaintCountFromApiPayload({ complaintCount: 0 }), 0);
  assert.equal(
    complaintCountFromApiPayload({
      content: { complaints: [{ complaintCount: 0 }, { total: 2 }] },
    }),
    2
  );
  assert.equal(
    complaintCountFromApiPayload({
      content: { complaints: [{ complaintCount: 4 }, {}] },
    }),
    null
  );
  assert.equal(
    complaintCountFromApiPayload({
      content: { complaints: [{ total: 3 }, { complaintCount: -1 }] },
    }),
    null
  );
  assert.equal(complaintCountFromApiPayload({ complaintCount: -2 }), null);
  assert.equal(
    complaintCountFromApiPayload({
      complaintCount: -2,
      content: { complaints: [{ complaintCount: 3 }] },
    }),
    null
  );
  assert.equal(
    complaintCountFromApiPayload({
      complaintCount: 0,
      content: { complaints: [{ complaintCount: 5 }] },
    }),
    0
  );
  assert.equal(complaintCountFromApiPayload({ content: { complaints: [] } }), null);
  assert.equal(complaintCountFromApiPayload(null), null);
});

test('a full carrier record is distinguished from a partial publishing fragment', () => {
  assert.equal(isFullFmcsaCarrierRecord(censusCarrier()), true);
  assert.equal(
    isFullFmcsaCarrierRecord({ legalName: 'American Van Lines', totalPowerUnits: 40, complaintCount: 99 }),
    false
  );
  const omitted = planSnapshotRaw(
    {
      ...storedCensus(),
      dotNumber: '614506',
      legalName: 'Old Name',
      allowedToOperate: 'Y',
    },
    snapshotFor(4, verifiedComplaintEvidence(4, later)),
    { currentUsdot: 'USDOT 0614506', resultingUsdot: '614506' }
  );
  assert.equal(omitted.writeRaw, true);
  assert.equal(omitted.droppedStoredCarrier, false);
  assert.equal(Object.hasOwn(omitted.raw ?? {}, 'commonAuthorityStatus'), false);
  assert.equal(Object.hasOwn(omitted.raw ?? {}, 'oosDate'), false);
  assert.deepEqual(omitted.raw?._safer_hhg_audit, saferAudit);
  assert.equal(omitted.complaintCount, 4);
});

test('a different stored carrier is not copied when the company USDOT stays the same', () => {
  const stored = {
    dotNumber: '1111111',
    legalName: 'Other Carrier',
    allowedToOperate: 'Y',
    commonAuthorityStatus: 'A',
    oosDate: '2019-05-01',
    cargoCarried: [{ cargoClassDesc: 'Household Goods' }],
    _supplemental: { cargoCarried: [{ cargoClassDesc: 'Household Goods' }] },
    _safer_hhg_audit: { householdGoods: true },
    _fmcsaComplaintEvidence: verifiedComplaintEvidence(7, earlier),
    complaintCount: 7,
  };
  const incoming = {
    dotNumber: '2000002',
    legalName: 'Right Carrier',
    allowedToOperate: 'Y',
    totalPowerUnits: 3,
  };
  const plan = planFmcsaRawWrite(stored, incoming, null, {
    currentUsdot: '2000002',
    resultingUsdot: '2000002',
  });
  assert.equal(plan.writeRaw, true);
  assert.equal(plan.droppedStoredCarrier, true);
  assert.equal(plan.setComplaintColumns, true);
  assert.equal(plan.complaintCount, null);
  const raw = plan.raw ?? {};
  assert.equal(raw.legalName, 'Right Carrier');
  assert.equal(raw.dotNumber, '2000002');
  assert.equal(Object.hasOwn(raw, 'cargoCarried'), false);
  assert.equal(Object.hasOwn(raw, '_supplemental'), false);
  assert.equal(Object.hasOwn(raw, '_safer_hhg_audit'), false);
  assert.equal(Object.hasOwn(raw, 'commonAuthorityStatus'), false);
  assert.equal(Object.hasOwn(raw, 'oosDate'), false);
  assert.equal(readFmcsaComplaintEvidence(raw)?.status, 'unavailable');
  assert.equal(readFmcsaComplaintCheckFailure(raw), null);

  const conflict = planFmcsaRawWrite(stored, incoming, null, {
    currentUsdot: '2000002',
    resultingUsdot: '2000002',
  });
  const foreign = planSnapshotRaw(
    stored,
    { ...snapshotFor(0, verifiedComplaintEvidence(0, later)), dotNumber: '1111111', raw: { ...censusCarrier(), dotNumber: '1111111' } },
    { currentUsdot: '2000002', resultingUsdot: '2000002' }
  );
  assert.equal(foreign.writeRaw, false);
  assert.equal(conflict.writeRaw, true);
});

test('a failed lookup keeps a verified zero and leaves a mismatched record unchanged', () => {
  const stored = {
    ...storedCensus(),
    dotNumber: '614506',
    _fmcsaComplaintEvidence: verifiedComplaintEvidence(0, earlier),
  };
  const failed = recordCarrierLookupFailure(stored, later, {
    currentUsdot: '614506',
    resultingUsdot: '614506',
  });
  assert.equal(failed.writeRaw, true);
  assert.deepEqual(readFmcsaComplaintEvidence(failed.raw), verifiedComplaintEvidence(0, earlier));
  assert.equal(readFmcsaComplaintCheckFailure(failed.raw)?.retrievedAt, later);
  assert.equal(failed.raw.commonAuthorityStatus, 'A');

  const mismatched = recordCarrierLookupFailure(
    { ...stored, dotNumber: '1111111' },
    later,
    { currentUsdot: '614506', resultingUsdot: '614506' }
  );
  assert.equal(mismatched.writeRaw, false);
  assert.equal(mismatched.raw.dotNumber, '1111111');
  assert.equal(readFmcsaComplaintCheckFailure(mismatched.raw), null);
});
