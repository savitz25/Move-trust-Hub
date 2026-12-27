import assert from 'node:assert/strict';
import test from 'node:test';
import { applyPublishedEnrichment, type PublishedEnrichmentInput } from './apply-published-enrichment';

function enrichment(raw: PublishedEnrichmentInput['fmcsaRaw']): PublishedEnrichmentInput {
  return {
    googleData: null,
    publicScrape: null,
    verificationSources: {},
    overallRating: 0,
    reviewCount: 0,
    bbbRating: 'NR',
    bbbAccredited: false,
    reputationScore: 1,
    coverage: 'Continental US',
    fmcsaRaw: raw,
    fmcsaLastChecked: '2026-12-27T00:00:00.000Z',
    fmcsaLegalName: 'Example',
    fmcsaSafetyRating: 'Not Rated',
    authorityActive: true,
    outOfService: false,
    complaintsLast12m: 4,
    revocationDate: null,
    dataHash: 'hash',
  };
}

function fakeAdmin(selectResult: { data: unknown; error: { message: string } | null }) {
  const updates: unknown[] = [];
  const api = {
    select() {
      return api;
    },
    update(patch: unknown) {
      updates.push(patch);
      return api;
    },
    or() {
      return api;
    },
    eq() {
      return api;
    },
    is() {
      return api;
    },
    maybeSingle: async () => selectResult,
    then(resolve: (value: { data: { id: string }[]; error: null }) => void) {
      resolve({ data: [{ id: 'harbor-movers' }], error: null });
    },
  };
  return {
    updates,
    client: { from: () => api } as never,
  };
}

test('a failed company read performs no enrichment write', async () => {
  const missing = fakeAdmin({ data: null, error: { message: 'connection refused' } });
  const log = await applyPublishedEnrichment(missing.client, 'harbor-movers', enrichment(null));
  assert.equal(missing.updates.length, 0);
  assert.deepEqual(log.patchAttempts, []);
  assert.equal(log.storageMode, 'failed');
  assert.match(log.error ?? '', /Could not read company harbor-movers: connection refused/);

  const absent = fakeAdmin({ data: null, error: null });
  const missingLog = await applyPublishedEnrichment(absent.client, 'harbor-movers', enrichment(null));
  assert.equal(absent.updates.length, 0);
  assert.deepEqual(missingLog.patchAttempts, []);
  assert.equal(missingLog.storageMode, 'failed');
  assert.match(missingLog.error ?? '', /No company found for harbor-movers/);
});

test('a found company still receives a same-USDOT partial overlay', async () => {
  const admin = fakeAdmin({
    data: {
      id: 'harbor-movers',
      slug: 'harbor-movers',
      usdot_number: '9001001',
      fmcsa_raw: {
        dotNumber: '9001001',
        legalName: 'Harbor',
        allowedToOperate: 'Y',
        censusNote: 'kept',
        _supplemental: {
          cargoCarried: [{ cargoClassDesc: 'Household Goods' }],
          authority: [{ authority: 'Common' }],
        },
        _safer_hhg_audit: { householdGoods: true },
      },
    },
    error: null,
  });
  const log = await applyPublishedEnrichment(
    admin.client,
    'harbor-movers',
    enrichment({ legalName: 'Harbor Movers', totalPowerUnits: 8 })
  );
  assert.equal(log.storageMode, 'verification_sources');
  assert.equal(admin.updates.length, 1);
  const patch = admin.updates[0] as { fmcsa_raw: Record<string, unknown> };
  assert.equal(patch.fmcsa_raw.censusNote, 'kept');
  assert.deepEqual(patch.fmcsa_raw._supplemental, {
    cargoCarried: [{ cargoClassDesc: 'Household Goods' }],
    authority: [{ authority: 'Common' }],
  });
  assert.deepEqual(patch.fmcsa_raw._safer_hhg_audit, { householdGoods: true });
  assert.equal(patch.fmcsa_raw.totalPowerUnits, 8);
});

test('a published full census keeps same-USDOT supplemental and drops omitted census fields', async () => {
  const storedSupplemental = {
    cargoCarried: [{ cargoClassDesc: 'Household Goods' }],
    authority: [{ authority: 'Common' }],
  };
  const admin = fakeAdmin({
    data: {
      id: 'harbor-movers',
      slug: 'harbor-movers',
      usdot_number: '9001001',
      fmcsa_raw: {
        dotNumber: '9001001',
        legalName: 'Harbor',
        allowedToOperate: 'Y',
        commonAuthorityStatus: 'A',
        oosDate: '2019-04-01',
        censusNote: 'kept',
        _supplemental: storedSupplemental,
        _safer_hhg_audit: { householdGoods: true },
      },
    },
    error: null,
  });
  const log = await applyPublishedEnrichment(
    admin.client,
    'harbor-movers',
    enrichment({
      dotNumber: '9001001',
      legalName: 'Harbor Movers',
      allowedToOperate: 'Y',
      phyStreet: '9 Dock Street',
      totalPowerUnits: 8,
    })
  );
  assert.equal(log.storageMode, 'verification_sources');
  assert.equal(admin.updates.length, 1);
  const patch = admin.updates[0] as { fmcsa_raw: Record<string, unknown> };
  assert.equal(patch.fmcsa_raw.legalName, 'Harbor Movers');
  assert.equal(patch.fmcsa_raw.phyStreet, '9 Dock Street');
  assert.equal(patch.fmcsa_raw.totalPowerUnits, 8);
  assert.equal(Object.hasOwn(patch.fmcsa_raw, 'commonAuthorityStatus'), false);
  assert.equal(Object.hasOwn(patch.fmcsa_raw, 'oosDate'), false);
  assert.equal(Object.hasOwn(patch.fmcsa_raw, 'censusNote'), false);
  assert.deepEqual(patch.fmcsa_raw._supplemental, storedSupplemental);
  assert.deepEqual(patch.fmcsa_raw._safer_hhg_audit, { householdGoods: true });
});

const FMCSA_COLUMNS = [
  'fmcsa_raw',
  'fmcsa_last_checked',
  'fmcsa_legal_name',
  'fmcsa_safety_rating',
  'fmcsa_complaints',
  'complaints_last_12m',
  'authority_active',
  'out_of_service',
  'revocation_date',
  'data_hash',
];

test('publishing an existing company without new FMCSA data leaves every stored FMCSA fact alone', async () => {
  const storedSource = { source: 'fmcsa_api', dot_number: '9001001', authority_active: true };
  const noLookup = { fmcsaLastChecked: null, fmcsaLegalName: 'Typed Name', authorityActive: null, dataHash: null };
  const cases: Array<[string, Partial<PublishedEnrichmentInput>]> = [
    ['null', { ...noLookup, fmcsaRaw: null }],
    ['empty object', { ...noLookup, fmcsaRaw: {} }],
    ['old suggestion record, nothing looked up', { ...noLookup, fmcsaRaw: { dotNumber: '9001001', legalName: 'Old' } }],
    ['null raw with a check time', { fmcsaRaw: null }],
    [
      'metadata only',
      { fmcsaRaw: { _fmcsaComplaintEvidence: { status: 'unavailable', source: 'fmcsa_complaints_api', retrievedAt: 'x' } } },
    ],
  ];
  for (const [label, overrides] of cases) {
    const admin = fakeAdmin({
      data: {
        id: 'harbor-movers',
        slug: 'harbor-movers',
        usdot_number: '9001001',
        fmcsa_raw: { dotNumber: '9001001', legalName: 'Harbor', allowedToOperate: 'Y' },
        verification_sources: { fmcsa: storedSource },
      },
      error: null,
    });
    const input = {
      ...enrichment(null),
      verificationSources: { fmcsa: { source: 'fmcsa_api', authority_active: null } },
      ...overrides,
    } as PublishedEnrichmentInput;
    const log = await applyPublishedEnrichment(admin.client, 'harbor-movers', input);
    assert.equal(log.storageMode, 'verification_sources', label);
    assert.equal(log.copied.fmcsa_raw, false, label);
    assert.equal(admin.updates.length, 1, label);
    const patch = admin.updates[0] as Record<string, unknown>;
    for (const column of FMCSA_COLUMNS) assert.equal(column in patch, false, `${label}: ${column}`);
    assert.deepEqual((patch.verification_sources as { fmcsa: unknown }).fmcsa, storedSource, label);
    assert.equal(patch.coverage, 'Continental US', `${label}: other fields still publish`);
  }
});

test('FMCSA data for a different USDOT rejects the whole enrichment write', async () => {
  const other = { dotNumber: '9001002', legalName: 'Other', allowedToOperate: 'Y' };
  const cases: Array<[string, Partial<PublishedEnrichmentInput>]> = [
    ['raw record', { fmcsaRaw: other }],
    ['raw record without a check time', { fmcsaRaw: other, fmcsaLastChecked: null }],
    ['partial raw record', { fmcsaRaw: { usdot: '9001002' } }],
    ['source entry only', { fmcsaRaw: null, verificationSources: { fmcsa: { dot_number: '9001002' } } as never }],
    ['source raw only', { fmcsaRaw: null, verificationSources: { fmcsa: { raw: other } } as never }],
  ];
  for (const [label, overrides] of cases) {
    const admin = fakeAdmin({
      data: {
        id: 'harbor-movers',
        slug: 'harbor-movers',
        usdot_number: '9001001',
        fmcsa_raw: { dotNumber: '9001001', legalName: 'Harbor', allowedToOperate: 'Y' },
      },
      error: null,
    });
    const log = await applyPublishedEnrichment(admin.client, 'harbor-movers', {
      ...enrichment(null),
      overallRating: 4.8,
      reviewCount: 90,
      bbbRating: 'A+',
      ...overrides,
    });
    assert.equal(admin.updates.length, 0, label);
    assert.deepEqual(log.patchAttempts, [], label);
    assert.equal(log.storageMode, 'failed', label);
    assert.ok(Object.values(log.copied).every((copied) => copied === false), label);
    assert.match(log.error ?? '', /names USDOT 9001002/, label);
  }
});

test('leading zeros, and a company with no USDOT on file, are not a mismatch', async () => {
  for (const usdot of ['0009001001', null]) {
    const admin = fakeAdmin({
      data: { id: 'harbor-movers', slug: 'harbor-movers', usdot_number: usdot, fmcsa_raw: null },
      error: null,
    });
    const log = await applyPublishedEnrichment(
      admin.client,
      'harbor-movers',
      enrichment({ dotNumber: '9001001', legalName: 'Harbor', allowedToOperate: 'Y' })
    );
    assert.equal(log.error, undefined, String(usdot));
    assert.equal(admin.updates.length, 1, String(usdot));
  }
});
