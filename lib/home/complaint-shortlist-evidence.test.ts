import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareCompaniesForDirectoryClient } from '@/lib/directory/directory-client-payload';
import {
  fmcsaRawWithComplaintEvidence,
  recordCarrierLookupFailure,
  unavailableComplaintEvidence,
  verifiedComplaintEvidence,
} from '@/lib/fmcsa/complaint-evidence';
import { fetchFmcsaCarrierForCompany } from '@/lib/fmcsa/refresh/fetch-company';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import {
  collectShortlist,
  fmcsaComplaintsOnFile,
  householdGoodsEvidence,
  isDefaultActiveAuthorityCarrier,
} from '@/lib/home/rank-movers-for-route';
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
    _safer_hhg_audit: { category: 'authorized_hhg_mover', looked_up_at: '2026-12-23T16:40:01-05:00' },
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
    'FMCSA complaint count is not available. The latest check failed.'
  );
  assert.equal(getComplaintEvidence(unavailable).status, 'not_available');
  assert.equal(formatComplaintEvidenceLabel(getComplaintEvidence(unavailable)), 'Not available');
  assert.equal(getComplaintEvidence(unsourced).status, 'not_available');

  // The stored count is not read, so a card does not claim there are no reviews.
  assert.equal(shortlistRatingLabel(zero), 'Rating not available');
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

function noComplaintsSlugs(raw: Record<string, unknown>, usdot: string, name: string) {
  const prepared = prepareCompaniesForDirectoryClient([
    mapCompanyRow(dbRow(usdot, name, raw, 0)),
  ]);
  const florida = statePlaceForRoute('FL');
  assert.ok(florida);
  const none = { ...DEFAULT_SHORTLIST_FILTERS, complaints: 'none' as const };
  const kept = [miami, florida].map((place) => {
    const pools = collectShortlist(prepared, place, null, { interstate: true, limit: 20 });
    const movers = pools.confirmed.map((company) => toRouteShortlistMover(company, null, 2026));
    return applyShortlistFilters(movers, none).map((mover) => mover.slug);
  });
  return { company: prepared[0], kept };
}

test('a failed whole-carrier lookup after a verified zero drops out of both No complaints shortlists and a later zero returns', () => {
  const stored = carrierRaw('9001001', {
    _fmcsaComplaintEvidence: verifiedComplaintEvidence(0, earlier),
  });
  const failed = recordCarrierLookupFailure(stored, later, {
    currentUsdot: '9001001',
    resultingUsdot: '9001001',
  });
  assert.equal(failed.writeRaw, true);
  assert.deepEqual(failed.raw._safer_hhg_audit, stored._safer_hhg_audit);
  const hidden = noComplaintsSlugs(failed.raw, '9001001', 'Harbor Zero Movers');
  assert.equal(
    formatComplaintEvidenceLabel(getComplaintEvidence(hidden.company)),
    'FMCSA complaint count is not available. The latest check failed.'
  );
  assert.deepEqual(hidden.kept, [[], []]);
  assert.equal(JSON.stringify(hidden.company).includes('_safer_hhg_audit'), false);

  const recoveredRaw = fmcsaRawWithComplaintEvidence(
    failed.raw,
    {
      dotNumber: '9001001',
      legalName: 'Example Movers LLC',
      complaintEvidence: verifiedComplaintEvidence(0, '2026-12-28T00:00:00.000Z'),
      raw: carrierRaw('9001001'),
    },
    { currentUsdot: '9001001', resultingUsdot: '9001001' }
  );
  const recovered = noComplaintsSlugs(recoveredRaw, '9001001', 'Harbor Zero Movers');
  assert.equal(
    formatComplaintEvidenceLabel(getComplaintEvidence(recovered.company)),
    '0 complaints recorded on Dec 28, 2026'
  );
  assert.deepEqual(recovered.kept, [['r1-9001001'], ['r1-9001001']]);

  const unavailable = recordCarrierLookupFailure(carrierRaw('9001006'), later, {
    currentUsdot: '9001006',
    resultingUsdot: '9001006',
  });
  const missing = noComplaintsSlugs(unavailable.raw, '9001006', 'Harbor Missing Movers');
  assert.equal(getComplaintEvidence(missing.company).status, 'not_available');
  assert.deepEqual(missing.kept, [[], []]);
});

test('a mocked FMCSA outage through fetch-company returns skipped_existing and leaves both shortlists', async () => {
  const stored = carrierRaw('9001001', {
    _fmcsaComplaintEvidence: verifiedComplaintEvidence(0, earlier),
  });
  const previousFetch = globalThis.fetch;
  const previousKey = process.env.FMCSA_WEB_KEY;
  process.env.FMCSA_WEB_KEY = 'test-key';
  globalThis.fetch = (async () => ({ ok: false, status: 503, json: async () => ({}) })) as typeof fetch;
  try {
    const result = await fetchFmcsaCarrierForCompany({
      usdot: '9001001',
      companyName: 'Harbor Zero Movers',
      headquarters: 'Miami, FL',
      fmcsaLastChecked: earlier,
      fmcsaRaw: stored,
      batchMode: false,
    });
    assert.equal(result.lookupMethod, 'skipped_existing');
    assert.match(result.skippedReason ?? '', /USDOT lookup failed/);
    assert.equal(result.snapshot, null);
    const failed = recordCarrierLookupFailure(stored, later, {
      currentUsdot: '9001001',
      resultingUsdot: '9001001',
    });
    const hidden = noComplaintsSlugs(failed.raw, '9001001', 'Harbor Zero Movers');
    assert.equal(
      formatComplaintEvidenceLabel(getComplaintEvidence(hidden.company)),
      'FMCSA complaint count is not available. The latest check failed.'
    );
    assert.deepEqual(hidden.kept, [[], []]);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.FMCSA_WEB_KEY;
    else process.env.FMCSA_WEB_KEY = previousKey;
  }
});

test('the household-goods authority filter follows the SAFER audit and drops contradicted companies', () => {
  const audited = (usdot: string, category: string, extra: Record<string, unknown> = {}) =>
    dbRow(usdot, `Harbor ${usdot} Movers`, carrierRaw(usdot, { _safer_hhg_audit: { category, usdot }, ...extra }), 0);
  const freight = { _supplemental: { cargoCarried: [{ cargoClassDesc: 'General Freight' }] } };
  const prepared = prepareCompaniesForDirectoryClient(
    [
      audited('9002001', 'authorized_hhg_mover'),
      audited('9002002', 'general_freight_only'),
      audited('9002003', 'authorized_hhg_mover', freight),
    ].map((row) => mapCompanyRow(row))
  );
  const pools = collectShortlist(prepared, miami, null, { interstate: true, limit: 20 });
  assert.deepEqual(pools.hidden, []);
  const movers = pools.confirmed.map((company) => toRouteShortlistMover(company, null, 2026));
  assert.deepEqual(movers.map((mover) => mover.slug), ['r1-9002001', 'r1-9002003']);
  const kept = applyShortlistFilters(movers, { ...DEFAULT_SHORTLIST_FILTERS, householdGoodsAuthority: true });
  assert.deepEqual(kept.map((mover) => mover.slug), ['r1-9002001']);
});

test('an audit that names another USDOT is unverified, not missing', () => {
  const authorized = (usdot?: string) => ({
    _safer_hhg_audit: { category: 'authorized_hhg_mover', usdot_status: 'OUT-OF-SERVICE', ...(usdot ? { usdot } : {}) },
  });
  const row = (usdot: string, raw: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    ...dbRow(usdot, `Harbor ${usdot} Movers`, raw, 0),
    entity_type: 'Carrier',
    ...extra,
  });
  const [mismatched, foreignRecord, unlabelled, local, noAudit] = prepareCompaniesForDirectoryClient(
    [
      // Would pass every pre-backfill rule on cargo and authority.
      row('9003001', carrierRaw('9003001', authorized('9009999'))),
      // The whole stored record is another carrier's, so its cargo and identity are ignored.
      row('9003002', carrierRaw('9009999', authorized('9009999'))),
      row('9003003', carrierRaw('9009999', authorized())),
      row('9003004', carrierRaw('9003004', authorized('9009999')), { service_scope: 'intrastate' }),
      // 001E: confirmed by an active authority code on its own record, not by the stored flag.
      row('9003005', carrierRaw('9003005', { _safer_hhg_audit: undefined, commonAuthorityStatus: 'A' })),
    ].map((item) => mapCompanyRow(item))
  );
  const all = [mismatched, foreignRecord, unlabelled, local, noAudit];
  for (const company of [mismatched, foreignRecord, unlabelled, local]) {
    assert.equal(company.saferHhgAuditCategory, 'unverified', company.slug);
    assert.equal(company.saferHhgAuditOutOfService, false, company.slug);
    assert.equal(company.saferHhgAuditLookedUpAt, null, company.slug);
    assert.equal(isDefaultActiveAuthorityCarrier(company), false, company.slug);
    assert.equal(householdGoodsEvidence(company, { interstate: true, localSlugs: new Set([company.slug]) }), null);
  }
  assert.equal(noAudit.saferHhgAuditCategory, null);

  const slugs = (pool: { slug: string }[]) => pool.map((company) => company.slug).sort();
  for (const includeUnconfirmed of [false, true]) {
    const interstate = collectShortlist(all, miami, null, { interstate: true, limit: 20, includeUnconfirmed });
    assert.deepEqual(slugs(interstate.confirmed), ['r1-9003005']);
    assert.deepEqual(interstate.hidden, []);
  }

  // Same state: the county assignment and the in-state mover record, nothing federal.
  const sameState = collectShortlist(all, miami, null, {
    interstate: false,
    limit: 20,
    localSlugs: new Set(['r1-9003001']),
  });
  assert.deepEqual(sameState.hidden, []);
  assert.deepEqual(
    sameState.confirmed.map((company) => [company.slug, company.householdGoodsEvidence]).sort(),
    [
      ['r1-9003001', 'county_assignment'],
      ['r1-9003004', 'state_listed_local'],
      ['r1-9003005', 'fmcsa_cargo'],
    ]
  );
  const filtered = applyShortlistFilters(
    sameState.confirmed.map((company) => toRouteShortlistMover(company, null, 2026)),
    { ...DEFAULT_SHORTLIST_FILTERS, householdGoodsAuthority: true }
  );
  assert.deepEqual(slugs(filtered), ['r1-9003005']);
});
