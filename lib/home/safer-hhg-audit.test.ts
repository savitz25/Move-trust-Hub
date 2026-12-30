import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { prepareCompaniesForDirectoryClient } from '@/lib/directory/directory-client-payload';
import {
  householdGoodsCargoListedFromRaw,
  SAFER_HHG_AUDIT_CATEGORIES,
  saferHhgAuditCategoryFromRaw,
  saferHhgAuditFromRaw,
} from '@/lib/fmcsa/household-goods-cargo';
import { applyRegulatoryEvidenceToCompany } from '@/lib/fmcsa/regulatory-evidence';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import type { Company } from '@/types';
import {
  collectShortlist,
  householdGoodsEvidence,
  isDefaultActiveAuthorityCarrier,
  rankMoversForPickup,
} from './rank-movers-for-route';

const SOURCE_SHA256 = 'f536c55911c662a034ad7f5c97605d8d390f033e29155f1c11131eb02cb766d9';
const APPLY_SQL = 'supabase/drafts/mth-safer-hhg-backfill-20261223-NOT-APPLIED.sql';
const ROLLBACK_SQL = 'supabase/drafts/ROLLBACK-mth-safer-hhg-backfill-20261223-NOT-APPLIED.sql';
const COUNT_SQL = 'supabase/drafts/READONLY-COUNT-mth-safer-hhg-backfill-20261223.sql';

function company(
  partial: Partial<Company> & Pick<Company, 'id' | 'slug' | 'name' | 'headquarters'>
): Company {
  return {
    shortDescription: '',
    description: '',
    foundedYear: 0,
    website: '',
    usdotNumber: '',
    mcNumber: '',
    fmcsaSafetyRating: 'Not Rated',
    fmcsaComplaints: 0,
    fmcsaShipments: 0,
    bbbRating: 'NR',
    bbbAccredited: false,
    overallRating: 0,
    reviewCount: 0,
    reputationScore: 0,
    yearsInBusiness: 0,
    avgPricePerMove: 0,
    priceRange: '',
    coverage: 'Continental US',
    services: [],
    specialties: [],
    ratingBreakdown: { fiveStar: 0, fourStar: 0, threeStar: 0, twoStar: 0, oneStar: 0 },
    ...partial,
  } as Company;
}

function audit(category: string, usdotStatus = 'ACTIVE') {
  return {
    _safer_hhg_audit: {
      category,
      hhg_carrier: category === 'authorized_hhg_mover' ? 'Y' : 'N',
      hhg_broker: 'N',
      hhg_forwarder: 'N',
      usdot_status: usdotStatus,
      oos_date: 'None',
      safer_data_as_of: '12/21/2026',
      looked_up_at: '2026-12-23T15:12:35-05:00',
      source_sha256: SOURCE_SHA256,
    },
  };
}

/** Same mapping mapCompanyRow applies to fmcsa_raw. */
function fromRaw(base: Company, raw: Record<string, unknown> | null): Company {
  const parsed = saferHhgAuditFromRaw(raw);
  return {
    ...base,
    fmcsaRaw: raw,
    householdGoodsCargoListed: householdGoodsCargoListedFromRaw(raw),
    saferHhgAuditCategory: parsed?.category ?? null,
    saferHhgAuditOutOfService: parsed?.outOfService === true,
  };
}

// Interstate carrier that passes PR #286's pre-backfill fallback on its own.
const interstate = company({
  id: 'i',
  slug: 'interstate-mover',
  name: 'Interstate Mover',
  headquarters: 'Miami, FL',
  serviceScope: 'interstate',
  usdotNumber: '5300001',
  entityType: 'Carrier',
  authorityActive: true,
  usdotStatus: 'ACTIVE',
});

const miami: UsZipPlace = {
  zip: '33101',
  lat: 25.7791,
  lng: -80.1978,
  city: 'Miami',
  stateCode: 'FL',
  stateName: 'Florida',
  stateSlug: 'florida',
};

test('the audit reader: absent, every category, and malformed audits', () => {
  assert.equal(saferHhgAuditFromRaw(null), null);
  assert.equal(saferHhgAuditFromRaw(undefined), null);
  assert.equal(saferHhgAuditFromRaw({}), null);
  assert.equal(saferHhgAuditFromRaw({ cargoCarried: ['Household Goods'] }), null);
  assert.equal(saferHhgAuditFromRaw({ _safer_hhg_audit: null }), null);
  assert.equal(saferHhgAuditFromRaw([audit('authorized_hhg_mover')]), null);

  assert.equal(SAFER_HHG_AUDIT_CATEGORIES.length, 7);
  for (const category of SAFER_HHG_AUDIT_CATEGORIES) {
    assert.equal(saferHhgAuditCategoryFromRaw(audit(category)), category);
    assert.equal(saferHhgAuditCategoryFromRaw(audit(`  ${category.toUpperCase()} `)), category);
  }
  // Anything present but not a known category is unclassified, never authorized.
  for (const bad of [{ category: 'authorized' }, { category: 7 }, {}, 'authorized_hhg_mover', ['x']]) {
    assert.equal(saferHhgAuditCategoryFromRaw({ _safer_hhg_audit: bad }), 'unclassified', JSON.stringify(bad));
  }

  assert.equal(saferHhgAuditFromRaw(audit('not_authorized_or_oos', 'OUT-OF-SERVICE'))?.outOfService, true);
  assert.equal(saferHhgAuditFromRaw(audit('not_authorized_or_oos', 'out of service'))?.outOfService, true);
  assert.equal(saferHhgAuditFromRaw(audit('not_authorized_or_oos', 'ACTIVE'))?.outOfService, false);
  assert.equal(saferHhgAuditFromRaw(audit('unknown_inactive_record', ''))?.outOfService, false);
});

test('interstate: only authorized_hhg_mover is kept when an audit is on file', () => {
  const expected: Record<string, string | null> = {
    authorized_hhg_mover: 'safer_hhg_audit',
    general_freight_only: null,
    broker_hhg_only: null,
    not_authorized_or_oos: null,
    hhg_freight_forwarder: null,
    unknown_inactive_record: null,
    unclassified: null,
  };
  for (const category of SAFER_HHG_AUDIT_CATEGORIES) {
    const c = fromRaw(interstate, audit(category));
    assert.equal(householdGoodsEvidence(c, { interstate: true }), expected[category], category);
    // Survives the client payload unchanged.
    const [payload] = prepareCompaniesForDirectoryClient([c]);
    assert.equal(payload?.saferHhgAuditCategory, category);
    assert.equal(householdGoodsEvidence(payload!, { interstate: true }), expected[category], `payload ${category}`);
  }
});

test('the audit overrides cargo, reviewed SAFER, and the fallback, in both directions', () => {
  // FMCSA cargo names household goods, but SAFER says general freight only: excluded.
  const cargoSaysHhg = fromRaw(interstate, {
    _supplemental: { cargoCarried: [{ cargoClassDesc: 'Household Goods' }] },
    ...audit('general_freight_only'),
  });
  assert.equal(cargoSaysHhg.householdGoodsCargoListed, true);
  assert.equal(householdGoodsEvidence(cargoSaysHhg, { interstate: true }), null);

  // Reviewed SAFER snapshot USDOT 614506, but the newer audit says broker only: excluded.
  // 001F: the reviewed snapshot attaches to American Van Lines by USDOT and name.
  const reviewed = fromRaw({ ...interstate, name: 'American Van Lines', usdotNumber: '614506' }, audit('broker_hhg_only'));
  assert.equal(householdGoodsEvidence(reviewed, { interstate: true }), null);
  assert.equal(
    householdGoodsEvidence({ ...reviewed, saferHhgAuditCategory: null }, { interstate: true }),
    'reviewed_safer'
  );

  // A cargo list without household goods, but SAFER authorizes HHG: kept on the audit.
  const cargoSaysFreight = fromRaw(interstate, {
    _supplemental: { cargoCarried: [{ cargoClassDesc: 'General Freight' }] },
    ...audit('authorized_hhg_mover'),
  });
  assert.equal(cargoSaysFreight.householdGoodsCargoListed, false);
  assert.equal(householdGoodsEvidence(cargoSaysFreight, { interstate: true }), 'safer_hhg_audit');
});

test('no audit on file: PR #286 fallback is unchanged', () => {
  const none = fromRaw(interstate, null);
  assert.equal(none.saferHhgAuditCategory, null);
  assert.equal(householdGoodsEvidence(none, { interstate: true }), 'active_operating_authority');
  const emptyCargo = fromRaw(interstate, { cargoCarried: [] });
  assert.equal(householdGoodsEvidence(emptyCargo, { interstate: true }), 'active_operating_authority');
  const hhgCargo = fromRaw(interstate, { cargoCarried: [{ cargoClassDesc: 'Household Goods' }] });
  assert.equal(householdGoodsEvidence(hhgCargo, { interstate: true }), 'fmcsa_cargo');
  const freightCargo = fromRaw(interstate, { cargoCarried: [{ cargoClassDesc: 'General Freight' }] });
  assert.equal(householdGoodsEvidence(freightCargo, { interstate: true }), null);
  // undefined (catalog rows, older payloads) behaves the same as null.
  assert.equal(
    householdGoodsEvidence({ ...interstate, saferHhgAuditCategory: undefined }, { interstate: true }),
    'active_operating_authority'
  );
});

test('inactive, out-of-service, and authority-off are excluded even with an authorized audit', () => {
  const authorized = fromRaw(interstate, audit('authorized_hhg_mover'));
  const cases: Company[] = [
    { ...authorized, slug: 'oos-flag', outOfService: true },
    { ...authorized, slug: 'oos-status', usdotStatus: 'OUT OF SERVICE' },
    { ...authorized, slug: 'inactive', usdotStatus: 'INACTIVE' },
    { ...authorized, slug: 'authority-off', authorityActive: false },
  ];
  for (const c of cases) {
    assert.equal(householdGoodsEvidence(c, { interstate: true }), null, c.slug);
    assert.equal(householdGoodsEvidence(c, { interstate: false }), null, c.slug);
  }

  // USDOT 3985620 (census statusCode I) through PR #283's resolver, audit or not.
  const fiftyTwoChecks = fromRaw(
    company({
      id: 'checks',
      slug: '52-checks-investments-llc',
      name: '52 Checks & Investments LLC',
      headquarters: 'Lutz, FL',
      usdotNumber: '3985620',
      entityType: 'Carrier',
      serviceScope: 'interstate',
      authorityActive: true,
      usdotStatus: 'ACTIVE',
      fmcsaLastChecked: '2026-11-25T00:00:00.000Z',
    }),
    {
      dotNumber: 3985620,
      statusCode: 'I',
      cargoCarried: [],
      allowedToOperate: 'Y',
      carrierOperation: { carrierOperationDesc: 'Interstate' },
      ...audit('authorized_hhg_mover'),
    }
  );
  const [payload] = prepareCompaniesForDirectoryClient([applyRegulatoryEvidenceToCompany(fiftyTwoChecks)]);
  assert.equal(householdGoodsEvidence(payload!, { interstate: true }), null);
});

test('same-state: SAFER OOS and confirmed non-HHG types never list; others keep local records only', () => {
  const local = company({
    id: 'l',
    slug: 'local-mover',
    name: 'Local Mover',
    headquarters: 'Miami, FL',
    serviceScope: 'intrastate',
    usdotNumber: '5300002',
    entityType: 'Carrier',
    authorityActive: true,
    usdotStatus: 'ACTIVE',
  });
  const county = new Set(['local-mover']);
  for (const category of ['general_freight_only', 'broker_hhg_only', 'hhg_freight_forwarder']) {
    const c = fromRaw(local, audit(category));
    assert.equal(householdGoodsEvidence(c, { interstate: false, localSlugs: county }), null, category);
  }
  const oos = fromRaw(local, audit('not_authorized_or_oos', 'OUT-OF-SERVICE'));
  assert.equal(householdGoodsEvidence(oos, { interstate: false, localSlugs: county }), null);

  // Federally not authorized (no interstate authority) but listed in-state: kept same-state only.
  for (const category of ['not_authorized_or_oos', 'unknown_inactive_record', 'unclassified']) {
    const c = fromRaw(local, audit(category, category === 'not_authorized_or_oos' ? 'ACTIVE' : ''));
    assert.equal(householdGoodsEvidence(c, { interstate: false }), 'state_listed_local', category);
    assert.equal(householdGoodsEvidence(c, { interstate: false, localSlugs: county }), 'county_assignment');
    assert.equal(householdGoodsEvidence(c, { interstate: true }), null, category);
  }

  // An interstate carrier with a non-authorized audit does not reach the federal fallback same-state.
  // D-9 (Founder review): unknown, inactive, unclassified and not-authorized-but-active
  // records never reach the federal active-authority fallback on any route.
  for (const [category, status] of [
    ['unknown_inactive_record', ''],
    ['unclassified', ''],
    ['not_authorized_or_oos', 'ACTIVE'],
  ] as const) {
    const bareInterstate = fromRaw(interstate, audit(category, status));
    assert.equal(householdGoodsEvidence(bareInterstate, { interstate: false }), null, category);
    assert.equal(householdGoodsEvidence(bareInterstate, { interstate: true }), null, category);
  }
  assert.equal(
    householdGoodsEvidence(fromRaw(interstate, audit('authorized_hhg_mover')), { interstate: false }),
    'safer_hhg_audit'
  );
});

test('interstate ranking keeps authorized and no-audit movers, drops the rest', () => {
  const rows = SAFER_HHG_AUDIT_CATEGORIES.map((category, i) =>
    fromRaw({ ...interstate, id: category, slug: category, name: category, usdotNumber: `53001${i}0` }, audit(category))
  );
  const noAudit = fromRaw({ ...interstate, id: 'n', slug: 'no-audit', name: 'No Audit', usdotNumber: '5300999' }, null);
  const ranked = rankMoversForPickup([...rows, noAudit], miami, null, { interstate: true });
  assert.deepEqual(ranked.map((m) => m.slug).sort(), ['authorized_hhg_mover', 'no-audit']);
  const byslug = Object.fromEntries(ranked.map((m) => [m.slug, m.householdGoodsEvidence]));
  assert.equal(byslug['authorized_hhg_mover'], 'safer_hhg_audit');
  assert.equal(byslug['no-audit'], 'active_operating_authority');
});

test('the audit decides every section: default list, per-tier list, and all companies on file', () => {
  const rows = SAFER_HHG_AUDIT_CATEGORIES.map((category, i) =>
    fromRaw({ ...interstate, id: category, slug: category, name: category, usdotNumber: `53001${i}0` }, audit(category))
  );
  for (const row of rows) {
    assert.equal(isDefaultActiveAuthorityCarrier(row), row.slug === 'authorized_hhg_mover', row.slug);
  }
  // On file with no audit and no active authority: still behind "Show all companies on file".
  const unconfirmed = company({ ...interstate, id: 'u', slug: 'unconfirmed', name: 'Unconfirmed', authorityActive: false });
  for (const isInterstate of [true, false]) {
    for (const extra of [{ limit: 50 }, { perTierLimit: 40 }, { perTierLimit: 40, includeUnconfirmed: true }]) {
      const pools = collectShortlist([...rows, unconfirmed], miami, null, { interstate: isInterstate, ...extra });
      const slugs = [...pools.confirmed, ...pools.hidden].map((m) => m.slug);
      assert.deepEqual([...new Set(slugs)].sort(), ['authorized_hhg_mover', 'unconfirmed']);
      assert.deepEqual(pools.hidden.map((m) => m.slug), ['unconfirmed']);
    }
  }
});

test('the audit key does not change regulatory evidence (PR #283 resolver)', () => {
  const qc = {
    dotNumber: 5300001,
    statusCode: 'A',
    allowedToOperate: 'Y',
    carrierOperation: { carrierOperationDesc: 'Interstate' },
  };
  const stamp = { ...interstate, fmcsaLastChecked: '2026-12-01T00:00:00.000Z' };
  // Every resolved field except fmcsaRaw itself must be identical.
  const pick = (c: Company) => {
    const { fmcsaRaw: _raw, ...rest } = c;
    return rest;
  };
  for (const raw of [null, qc]) {
    const before = applyRegulatoryEvidenceToCompany({ ...stamp, fmcsaRaw: raw });
    for (const category of ['authorized_hhg_mover', 'general_freight_only', 'unknown_inactive_record']) {
      const withAudit = { ...(raw ?? {}), ...audit(category) };
      const after = applyRegulatoryEvidenceToCompany({ ...stamp, fmcsaRaw: withAudit });
      assert.deepEqual(pick(after), pick(before), `${raw ? 'qc' : 'null'} + ${category}`);
    }
  }
});

test('SQL drafts: NOT APPLIED, transactional, additive, guarded, and keyed on normalized USDOT', () => {
  assert.ok(existsSync(APPLY_SQL) && existsSync(ROLLBACK_SQL) && existsSync(COUNT_SQL));
  assert.ok(!readdirSync('supabase/migrations').some((f) => /safer-hhg/i.test(f)));

  const sql = readFileSync(APPLY_SQL, 'utf8');
  assert.match(sql, /^-- NOT APPLIED\./);
  assert.ok(!sql.includes('\r'), 'LF line endings');
  assert.equal((sql.match(/^BEGIN;$/gm) ?? []).length, 1);
  assert.equal((sql.match(/^COMMIT;$/gm) ?? []).length, 1);
  assert.ok(sql.trimEnd().endsWith('COMMIT;'));

  const values = sql.match(/^    \('\d+', '[a-z_]+'/gm) ?? [];
  assert.equal(values.length, 4601);
  const usdots = values.map((v) => v.match(/'(\d+)'/)![1]);
  assert.equal(new Set(usdots).size, 4601);
  const sorted = [...usdots].sort((a, b) => Number(a) - Number(b));
  assert.deepEqual(usdots, sorted, 'rows sorted by numeric USDOT');
  const counts: Record<string, number> = {};
  for (const v of values) {
    const category = v.match(/', '([a-z_]+)'$/)![1];
    counts[category] = (counts[category] ?? 0) + 1;
  }
  assert.deepEqual(counts, {
    authorized_hhg_mover: 2835,
    general_freight_only: 660,
    broker_hhg_only: 233,
    not_authorized_or_oos: 210,
    hhg_freight_forwarder: 140,
    unknown_inactive_record: 522,
    unclassified: 1,
  });
  assert.match(sql, /^    \('261521', 'unclassified', /m);

  // The committed draft refuses to run until the expected count is pinned (D-3).
  assert.match(sql, /expected_matches constant integer := 4601;/);
  assert.match(sql, /IF expected_matches IS NULL THEN\n    RAISE EXCEPTION/);
  assert.match(sql, /IF matched <> expected_matches THEN\n    RAISE EXCEPTION/);
  // A different existing audit stops it; a written count that is off rolls it back.
  assert.match(sql, /IF conflicting > 0 THEN\n    RAISE EXCEPTION/);
  assert.match(sql, /IF written <> to_write THEN\n    RAISE EXCEPTION/);
  // Only rows with no audit yet are written, so a repeat apply writes nothing.
  assert.match(sql, /AND \(c\.fmcsa_raw IS NULL OR \(jsonb_typeof\(c\.fmcsa_raw\) = 'object' AND NOT c\.fmcsa_raw \? '_safer_hhg_audit'\)\);/);
  // Scope: PUBLISHABLE only, normalized USDOT join, matched USDOT stored in the audit.
  assert.equal((sql.match(/c\.publication_state = 'PUBLISHABLE'/g) ?? []).length, 3);
  assert.doesNotMatch(sql, /INDEXABLE|VERIFIED/);
  assert.match(sql, /ltrim\(regexp_replace\(coalesce\(c\.usdot_number, ''\), '\\D', '', 'g'\), '0'\) = s\.usdot/);
  assert.ok(sql.includes(`'source_sha256', '${SOURCE_SHA256}'`));
  assert.match(sql, /'usdot', v\.usdot::text,/);
  assert.match(sql, /jsonb_build_object\('raw_was_null', c\.fmcsa_raw IS NULL\)/);
  const keys = [...sql.matchAll(/^    '([a-z0-9_]+)', v\./gm)].map((m) => m[1]);
  assert.deepEqual(keys, [
    'category',
    'hhg_carrier',
    'hhg_broker',
    'hhg_forwarder',
    'usdot_status',
    'oos_date',
    'safer_data_as_of',
    'looked_up_at',
    'usdot',
  ]);
  const code = sql
    .split('\n')
    .filter((line) => !line.startsWith('--'))
    .join('\n');
  assert.doesNotMatch(code, /cargoCarried|_supplemental/i, 'never writes cargoCarried');
  assert.doesNotMatch(code.replace(') ON COMMIT DROP;', ''), /\b(DELETE|DROP|ALTER|GRANT|REVOKE|POLICY|TRUNCATE)\b/i);
  // The only CREATE is the session temp table, dropped at COMMIT; the only INSERT fills it.
  assert.deepEqual(code.match(/\bCREATE\b[^\n]*/gi), ['CREATE TEMP TABLE safer_hhg_audit_src_20261223 (']);
  assert.match(code, /\) ON COMMIT DROP;/);
  assert.deepEqual(code.match(/\bINSERT\b[^\n]*/gi), ['INSERT INTO safer_hhg_audit_src_20261223 (usdot, audit)']);
  assert.equal((code.match(/\bUPDATE\b/g) ?? []).length, 2, 'FOR UPDATE lock + one UPDATE of public.companies');
  assert.match(code, /FOR UPDATE OF c;/);

  const rollback = readFileSync(ROLLBACK_SQL, 'utf8');
  assert.match(rollback, /^-- NOT APPLIED\./);
  const rb = rollback.split('\n').filter((line) => !line.startsWith('--')).join('\n');
  assert.match(rb, /WHERE jsonb_typeof\(c\.fmcsa_raw\) = 'object'/);
  assert.match(rb, /AND jsonb_typeof\(c\.fmcsa_raw -> '_safer_hhg_audit'\) = 'object'/);
  assert.ok(rb.includes(`AND c.fmcsa_raw -> '_safer_hhg_audit' ->> 'source_sha256' = '${SOURCE_SHA256}';`));
  assert.match(rb, /WHEN c\.fmcsa_raw -> '_safer_hhg_audit' ->> 'raw_was_null' = 'true'\n\s+AND c\.fmcsa_raw - '_safer_hhg_audit' = '\{\}'::jsonb THEN NULL/);
  assert.doesNotMatch(rb, /\b(DELETE|INSERT|DROP|ALTER|GRANT|REVOKE|POLICY|TRUNCATE|CREATE)\b/i);
  assert.doesNotMatch(rb, /\bfmcsa_raw \? /, 'no bare ? test: it also matches array elements');

  const count = readFileSync(COUNT_SQL, 'utf8');
  assert.match(count, /^-- READ ONLY\./);
  assert.match(count, /^BEGIN TRANSACTION READ ONLY;$/m);
  assert.ok(count.trimEnd().endsWith('ROLLBACK;'));
  assert.doesNotMatch(
    count.split('\n').filter((l) => !l.startsWith('--')).join('\n'),
    /\b(UPDATE|DELETE|INSERT|DROP|ALTER|GRANT|REVOKE|CREATE|TRUNCATE|COMMIT)\b/i
  );
  assert.equal((count.match(/\('\d+', '[a-z_]+'\)/g) ?? []).length, 4601);
  assert.match(count, /coalesce\(publication_state, '\(NULL\)'\)/);
  assert.match(count, /AS fmcsa_raw_null,/);
  assert.match(count, /AS fmcsa_raw_non_object,/);
});

test('generator: CSV parsing, SHA gate, and rollback text match the committed drafts', async () => {
  const gen = await import('../../scripts/generate-safer-hhg-backfill-sql.mjs');
  assert.deepEqual(gen.parseCsv('a,b\r\n"x, ""y""",\n'), [
    ['a', 'b'],
    ['x, "y"', ''],
  ]);
  assert.equal(gen.SOURCE_SHA256, SOURCE_SHA256);
  assert.throws(() => gen.loadAuditRows(Buffer.from('usdot,category\n1,x\n')), /does not match/);
  assert.equal(gen.renderRollbackSql(), readFileSync(ROLLBACK_SQL, 'utf8'));
  // Pinning the expected count changes only that constant and its header line.
  const rows = [
    { usdot: '1', category: 'authorized_hhg_mover', hhg_carrier: 'Y', hhg_broker: 'N', hhg_forwarder: 'N', usdot_status: 'ACTIVE', oos_date: 'None', safer_data_as_of: '12/21/2026', looked_up_at: 'x' },
  ];
  const unset = gen.renderApplySql(rows);
  const pinned = gen.renderApplySql(rows, { expectedMatches: 7 });
  assert.match(pinned, /expected_matches constant integer := 7;/);
  const diff = unset.split('\n').filter((line: string, i: number) => line !== pinned.split('\n')[i]);
  assert.equal(diff.length, 2);
  assert.throws(() => gen.renderApplySql(rows, { expectedMatches: -1 }));
});
