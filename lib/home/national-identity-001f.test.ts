/**
 * MOVE-SEO-RELIABILITY-001F, blocker B: national van-line and reviewed SAFER association.
 *
 * A USDOT alone never carries a van line's reviewed SAFER evidence or National classification to
 * another business, and a default "Continental US" coverage value never makes a company national.
 * Checked on confirmed shortlists and on the "Show all companies on file" pool.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import { isReviewedNationalVanLine } from '@/lib/home/national-van-lines';
import {
  classifyMoverCoverage,
  collectShortlist,
  householdGoodsEvidence,
  isNationalCarrier,
} from '@/lib/home/rank-movers-for-route';
import { householdGoodsAuthorityOnFile } from '@/lib/home/resolve-route-from-zip';
import { mapCompanyRow } from '@/lib/supabase/queries/companies';
import type { Company } from '@/types';

const miami = {
  zip: '33101', lat: 25.7791, lng: -80.1978, city: 'Miami',
  stateCode: 'FL', stateName: 'Florida', stateSlug: 'florida',
} as UsZipPlace;

const HHG = { cargoCarried: [{ cargoClassDesc: 'Household Goods' }] };
const active = (dot: number, legalName: string) => ({
  dotNumber: dot, legalName, statusCode: 'A', allowedToOperate: 'Y',
  commonAuthorityStatus: 'A', contractAuthorityStatus: 'A', brokerAuthorityStatus: 'A', ...HHG,
});

function live(slug: string, name: string, usdot: string, headquarters: string, extra: Record<string, unknown> = {}): Company {
  return mapCompanyRow({
    id: slug, slug, name, headquarters, usdot_number: usdot, mc_number: '',
    service_scope: 'interstate', entity_type: 'Carrier/Broker', services: ['Full Service'],
    coverage: null, authority_active: true, out_of_service: false,
    fmcsa_last_checked: '2026-12-01T00:00:00Z', publication_state: 'PUBLISHABLE',
    fmcsa_raw: null,
    ...extra,
  });
}

const atlas = live('atlas-van-lines', 'Atlas Van Lines', '125550', 'Evansville, IN', {
  fmcsa_raw: active(125550, 'ATLAS VAN LINES INC'),
});
const atlasSnapshotOnly = live('atlas-van-lines-2', 'Atlas Van Lines', '125550', 'Evansville, IN', {
  authority_active: null,
});
const unknownMovers = live('unknown-movers', 'Unknown Movers', '125550', 'Evansville, IN');
const unknownMoversStatedNational = live('unknown-movers-2', 'Unknown Movers', '125550', 'Evansville, IN', {
  coverage: 'Continental US',
});
const wheaton = live('wheaton-world-wide', 'Wheaton World Wide Moving', '70719', 'Indianapolis, IN', {
  fmcsa_raw: active(70719, 'WHEATON VAN LINES INC'),
});
const secure = live('secure-moving-storage', 'Secure Moving & Storage', '70719', 'Pelham, AL');
const defaultCoverage = live('default-coverage-carrier', 'Lone Star Haulers', '3990020', 'Dallas, TX', {
  fmcsa_raw: active(3990020, 'LONE STAR HAULERS LLC'),
});
const floridaLocal = live('florida-local', 'Biscayne Local Movers', '', 'Miami, FL', {
  service_scope: 'intrastate', entity_type: null, services: ['Local Mover'], fmcsa_last_checked: null,
});

const all = [atlas, atlasSnapshotOnly, unknownMovers, unknownMoversStatedNational, wheaton, secure, defaultCoverage, floridaLocal];

function pools(interstate: boolean, localSlugs?: Set<string>) {
  const confirmed = collectShortlist(all, miami, null, { interstate, limit: 50, localSlugs });
  const showAll = collectShortlist(all, miami, null, { interstate, limit: 50, includeUnconfirmed: true, localSlugs });
  return { confirmed, showAll, rows: [...showAll.confirmed, ...showAll.hidden] };
}

describe('001F: van-line identity is USDOT and name', () => {
  it('only the van line itself is a reviewed national van line', () => {
    assert.equal(isReviewedNationalVanLine(atlas), true);
    assert.equal(isReviewedNationalVanLine(wheaton), true);
    assert.equal(isReviewedNationalVanLine(unknownMovers), false);
    assert.equal(isReviewedNationalVanLine(secure), false);
    assert.equal(isReviewedNationalVanLine({ name: 'A.C. White Transfer & Storage', slug: 'x', usdotNumber: '125550' }), false);
  });

  it('a default coverage value is not national coverage; a stated one is', () => {
    assert.equal(defaultCoverage.coverage, 'Continental US');
    assert.equal(defaultCoverage.coverageListed, false);
    assert.equal(isNationalCarrier(defaultCoverage), false);
    assert.equal(isNationalCarrier(unknownMoversStatedNational), true);
  });
});

describe('001F: interstate shortlist from Miami', () => {
  const { confirmed, rows } = pools(true);
  const slugs = (list: { slug: string }[]) => list.map((c) => c.slug).sort();

  it('Atlas is the genuine positive control: confirmed, National, reviewed household-goods authority', () => {
    const row = confirmed.confirmed.find((c) => c.slug === 'atlas-van-lines');
    assert.ok(row);
    assert.equal(row!.coverageTier, 'national');
    assert.equal(householdGoodsAuthorityOnFile(row!), true);
    const snapshotOnly = confirmed.confirmed.find((c) => c.slug === 'atlas-van-lines-2');
    assert.ok(snapshotOnly, 'an Atlas-named row with no record is confirmed by its own reviewed snapshot');
    assert.equal(householdGoodsEvidence(snapshotOnly!, { interstate: true }), 'reviewed_safer');
  });

  it('Unknown Movers on 125550 inherits none of Atlas evidence or classification', () => {
    for (const company of [unknownMovers, unknownMoversStatedNational]) {
      assert.notEqual(householdGoodsEvidence(company, { interstate: true }), 'reviewed_safer', company.slug);
      assert.equal(classifyMoverCoverage(company, miami, null), 'outside', company.slug);
    }
    assert.deepEqual(slugs(confirmed.confirmed).filter((s) => s.startsWith('unknown')), []);
    for (const row of rows.filter((c) => c.slug.startsWith('unknown'))) {
      assert.notEqual(row.coverageTier, 'national', row.slug);
      assert.equal(row.householdGoodsEvidence, null, row.slug);
      assert.equal(householdGoodsAuthorityOnFile(row), false, row.slug);
    }
  });

  it('Secure Moving on 70719 inherits none of Wheaton classification', () => {
    assert.equal(classifyMoverCoverage(secure, miami, null), 'outside');
    assert.equal(confirmed.confirmed.some((c) => c.slug === 'secure-moving-storage'), false);
    for (const row of rows.filter((c) => c.slug === 'secure-moving-storage')) {
      assert.notEqual(row.coverageTier, 'national');
      assert.equal(householdGoodsAuthorityOnFile(row), false);
    }
    const w = confirmed.confirmed.find((c) => c.slug === 'wheaton-world-wide');
    assert.equal(w?.coverageTier, 'national', 'Wheaton itself stays National');
  });

  it('a default Continental US value does not bring an out-of-state carrier into the pickup area', () => {
    assert.equal(rows.some((c) => c.slug === 'default-coverage-carrier'), false);
  });

  it('the state-only Florida mover is never on the interstate list', () => {
    assert.equal(confirmed.confirmed.some((c) => c.slug === 'florida-local'), false);
  });
});

describe('001F: same-state shortlist keeps valid state-only eligibility', () => {
  it('the Florida state-listed mover stays confirmed in state, with no federal claim', () => {
    const { confirmed } = pools(false, new Set(['florida-local']));
    const row = confirmed.confirmed.find((c) => c.slug === 'florida-local');
    assert.ok(row);
    assert.notEqual(row!.coverageTier, 'national');
    assert.equal(householdGoodsAuthorityOnFile(row!), false);
  });
});
