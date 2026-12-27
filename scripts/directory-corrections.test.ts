import assert from 'node:assert/strict';
import test from 'node:test';
import { readFmcsaComplaintEvidence } from '@/lib/fmcsa/complaint-evidence';
import type { CompanyRefreshRow, FmcsaCarrierSnapshot } from '@/lib/fmcsa/refresh/types';
import { buildJkMovingFmcsaUpdate } from './directory-corrections';

function company(usdot: string, raw: Record<string, unknown>): CompanyRefreshRow {
  return {
    id: 'jk',
    slug: 'jk-moving-services',
    name: 'JK Moving',
    headquarters: 'Sterling, VA',
    usdot_number: usdot,
    mc_number: null,
    fmcsa_safety_rating: 'Not Rated',
    fmcsa_complaints: 9,
    fmcsa_shipments: 1000,
    authority_active: true,
    out_of_service: false,
    complaints_last_12m: 9,
    revocation_date: null,
    data_hash: null,
    fmcsa_last_checked: '2026-12-01T00:00:00.000Z',
    fmcsa_raw: raw,
    services: [],
    reputation_score: 10,
    overall_rating: 0,
    review_count: 0,
    bbb_rating: 'NR',
    bbb_accredited: false,
    is_verified: false,
    years_in_business: 1,
  };
}

function snapshot(dot: string, evidence?: FmcsaCarrierSnapshot['complaintEvidence']): FmcsaCarrierSnapshot {
  return {
    dotNumber: dot,
    legalName: 'JK Moving Services',
    allowedToOperate: true,
    authorityActive: true,
    outOfService: false,
    safetyRating: 'Not Rated',
    complaintsLast12m: evidence?.status === 'verified' ? evidence.count : null,
    complaintEvidence: evidence,
    shipments: 1000,
    revocationDate: null,
    raw: {
      dotNumber: dot,
      legalName: 'JK Moving Services',
      allowedToOperate: 'Y',
      totalPowerUnits: 20,
    },
  };
}

const oldRaw = {
  dotNumber: '9990001',
  legalName: 'Previous Carrier',
  allowedToOperate: 'Y',
  commonAuthorityStatus: 'A',
  oosDate: '2018-01-01',
  cargoCarried: [{ cargoClassDesc: 'Household Goods' }],
  _safer_hhg_audit: { householdGoods: true },
  _fmcsaComplaintEvidence: {
    status: 'verified',
    count: 9,
    source: 'fmcsa_complaints_api',
    retrievedAt: '2026-12-01T00:00:00.000Z',
  },
};

test('changing the JK Moving USDOT does not carry the previous carrier', () => {
  const payload = buildJkMovingFmcsaUpdate(
    company('9990001', oldRaw),
    snapshot('1065394'),
    '2026-12-27T12:00:00.000Z'
  );
  assert.equal(payload.usdot_number, '1065394');
  const raw = payload.fmcsa_raw as Record<string, unknown>;
  assert.equal(raw.dotNumber, '1065394');
  assert.equal(raw.legalName, 'JK Moving Services');
  assert.equal(Object.hasOwn(raw, '_safer_hhg_audit'), false);
  assert.equal(Object.hasOwn(raw, 'cargoCarried'), false);
  assert.equal(Object.hasOwn(raw, 'commonAuthorityStatus'), false);
  assert.equal(readFmcsaComplaintEvidence(raw)?.status, 'unavailable');
  assert.equal(payload.fmcsa_complaints, null);
  assert.equal(payload.complaints_last_12m, null);
});

test('a snapshot for a different USDOT is not written as JK Moving', () => {
  assert.throws(
    () => buildJkMovingFmcsaUpdate(company('9990001', oldRaw), snapshot('5555555'), '2026-12-27T12:00:00.000Z'),
    /does not match USDOT 1065394/
  );
});
