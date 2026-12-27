import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareCompaniesForDirectoryClient } from '@/lib/directory/directory-client-payload';
import {
  unavailableComplaintEvidence,
  verifiedComplaintEvidence,
} from '@/lib/fmcsa/complaint-evidence';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import { collectShortlist, fmcsaComplaintsOnFile } from '@/lib/home/rank-movers-for-route';
import { toRouteShortlistMover } from '@/lib/home/resolve-route-from-zip';
import {
  applyShortlistFilters,
  DEFAULT_SHORTLIST_FILTERS,
  shortlistRatingLabel,
} from '@/lib/home/shortlist-filters';
import { statePlaceForRoute } from '@/lib/home/state-route-place';
import { mapCompanyRow } from '@/lib/supabase/queries/companies';
import { formatComplaintEvidenceLabel, getComplaintEvidence } from '@/lib/trust/profile-metrics';
import { withheldRatingLabel } from '@/lib/verification/rating-provenance';

const earlier = '2026-12-26T12:00:00.000Z';
const later = '2026-12-27T18:30:00.000Z';

const miami: UsZipPlace = {
  zip: '33101',
  lat: 25.7791,
  lng: -80.1978,
  city: 'Miami',
  stateCode: 'FL',
  stateName: 'Florida',
  stateSlug: 'florida',
};

function carrierRaw(dot: string, extra: Record<string, unknown> = {}) {
  return {
    dotNumber: dot,
    legalName: 'Example Movers LLC',
    statusCode: 'A',
    allowedToOperate: 'Y',
    totalPowerUnits: 12,
    complaintCount: 187,
    cargoCarried: [{ cargoClassDesc: 'Household Goods' }],
    _safer_hhg_audit: { householdGoods: true, retrievedAt: '2026-12-27' },
    ...extra,
  };
}

function dbRow(
  usdot: string,
  name: string,
  raw: Record<string, unknown> | null,
  reviewCount: number | null
) {
  return {
    id: `r1-${usdot}`,
    slug: `r1-${usdot}`,
    name,
    headquarters: 'Miami, FL',
    usdot_number: usdot,
    service_scope: 'interstate',
    authority_active: true,
    out_of_service: false,
    fmcsa_last_checked: later,
    fmcsa_complaints: 187,
    complaints_last_12m: 187,
    review_count: reviewCount,
    overall_rating: null,
    fmcsa_raw: raw,
  };
}

test('database rows reach both ZIP and state No complaints filters without the census blob', () => {
  const rows = [
    dbRow(
      '9001001',
      'Harbor Zero Movers',
      carrierRaw('9001001', {
        _fmcsaComplaintEvidence: verifiedComplaintEvidence(0, earlier),
      }),
      0
    ),
    dbRow(
      '9001002',
      'Harbor Some Movers',
      carrierRaw('9001002', {
        _fmcsaComplaintEvidence: verifiedComplaintEvidence(4, earlier),
      }),
      null
    ),
    dbRow(
      '9001003',
      'Harbor Unsourced Movers',
      carrierRaw('9001003', { complaintCount: 51, totalComplaints: 121 }),
      null
    ),
    dbRow(
      '9001004',
      'Harbor Failed Movers',
      carrierRaw('9001004', {
        _fmcsaComplaintEvidence: verifiedComplaintEvidence(0, earlier),
        _fmcsaComplaintCheckFailure: {
          source: 'fmcsa_complaints_api',
          retrievedAt: later,
        },
      }),
      0
    ),
    dbRow(
      '9001005',
      'Harbor Unavailable Movers',
      carrierRaw('9001005', {
        _fmcsaComplaintEvidence: unavailableComplaintEvidence(later),
      }),
      null
    ),
  ];

  const mapped = rows.map((row) => mapCompanyRow(row));
  const prepared = prepareCompaniesForDirectoryClient(mapped);
  assert.equal(prepared.length, rows.length);

  for (const company of prepared) {
    assert.equal(company.fmcsaRaw ?? null, null);
    const packed = JSON.stringify(company);
    assert.equal(packed.includes('_safer_hhg_audit'), false);
    assert.equal(packed.includes('totalPowerUnits'), false);
    assert.equal(packed.includes('complaintCount'), false);
  }

  const bySlug = new Map(prepared.map((company) => [company.slug, company]));
  const zero = bySlug.get('r1-9001001');
  const some = bySlug.get('r1-9001002');
  const unsourced = bySlug.get('r1-9001003');
  const failed = bySlug.get('r1-9001004');
  const unavailable = bySlug.get('r1-9001005');
  assert.ok(zero && some && unsourced && failed && unavailable);

  assert.deepEqual(zero.complaintEvidence, {
    count: 0,
    source: 'fmcsa_complaints_api',
    retrievedAt: earlier,
    failedCheck: false,
  });
  assert.deepEqual(some.complaintEvidence, {
    count: 4,
    source: 'fmcsa_complaints_api',
    retrievedAt: earlier,
    failedCheck: false,
  });
  assert.equal(unsourced.complaintEvidence ?? null, null);
  assert.deepEqual(failed.complaintEvidence, {
    count: 0,
    source: 'fmcsa_complaints_api',
    retrievedAt: earlier,
    failedCheck: true,
  });
  assert.deepEqual(unavailable.complaintEvidence, {
    count: null,
    source: 'fmcsa_complaints_api',
    retrievedAt: later,
    failedCheck: true,
  });

  assert.equal(fmcsaComplaintsOnFile(zero), 0);
  assert.equal(fmcsaComplaintsOnFile(some), 4);
  assert.equal(fmcsaComplaintsOnFile(unsourced), null);
  assert.equal(fmcsaComplaintsOnFile(failed), null);
  assert.equal(fmcsaComplaintsOnFile(unavailable), null);

  assert.equal(
    formatComplaintEvidenceLabel(getComplaintEvidence(failed)),
    '0 complaints recorded on Dec 26, 2026. The latest check failed.'
  );
  assert.equal(getComplaintEvidence(unavailable).status, 'not_available');
  assert.equal(formatComplaintEvidenceLabel(getComplaintEvidence(unavailable)), 'Not available');
  assert.equal(getComplaintEvidence(unsourced).status, 'not_available');

  assert.equal(shortlistRatingLabel(zero), 'No reviews yet');
  assert.equal(shortlistRatingLabel(some), 'Rating not available');
  assert.equal(withheldRatingLabel({ withheldReason: 'unsourced_seed' }), 'Rating not available');
  assert.match(withheldRatingLabel({ withheldReason: 'ownership unproven' }), /^Rating withheld · /);

  const florida = statePlaceForRoute('FL');
  assert.ok(florida);
  const none = { ...DEFAULT_SHORTLIST_FILTERS, complaints: 'none' as const };
  for (const place of [miami, florida]) {
    const pools = collectShortlist(prepared, place, null, { interstate: true, limit: 20 });
    const movers = pools.confirmed.map((company) => toRouteShortlistMover(company, null, 2026));
    const slugs = new Set(movers.map((mover) => mover.slug));
    for (const id of [
      'r1-9001001',
      'r1-9001002',
      'r1-9001003',
      'r1-9001004',
      'r1-9001005',
    ]) {
      assert.equal(slugs.has(id), true, `${id} missing from ${place.zip || place.stateCode}`);
    }
    const kept = applyShortlistFilters(movers, none).map((mover) => mover.slug);
    assert.deepEqual(kept, ['r1-9001001']);
  }
});
