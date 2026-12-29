import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { prepareCompaniesForDirectoryClient } from '@/lib/directory/directory-client-payload';
import { householdGoodsCargoListedFromRaw } from '@/lib/fmcsa/household-goods-cargo';
import { applyRegulatoryEvidenceToCompany } from '@/lib/fmcsa/regulatory-evidence';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import type { HomeRouteMover } from '@/lib/home/resolve-route-from-zip';
import type { Company } from '@/types';
import {
  collectShortlist,
  fmcsaComplaintsOnFile,
  householdGoodsEvidence,
  pickupDistance,
  rankMoversForPickup,
  servesStateOnFile,
  yearsOnFile,
} from './rank-movers-for-route';
import { HHG_AUTHORITY_FILTER_LABEL, HHG_AUTHORITY_SAFER_RETRIEVED_AT } from '@/lib/fmcsa/hhg-authority-retrieved-at';
import { verifiedComplaintEvidence } from '@/lib/fmcsa/complaint-evidence';
import {
  applyShortlistFilters,
  countActiveShortlistFilters,
  DEFAULT_SHORTLIST_FILTERS,
  formatPickupMiles,
  formatSourcedRating,
  hasDisplayableStarRating,
  shortlistRatingLabel,
} from './shortlist-filters';
import { statePlaceForRoute } from './state-route-place';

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

const miami: UsZipPlace = {
  zip: '33101',
  lat: 25.7791,
  lng: -80.1978,
  city: 'Miami',
  stateCode: 'FL',
  stateName: 'Florida',
  stateSlug: 'florida',
};

// ---------------------------------------------------------------------------
// 1. Non-HHG / unauthorized exclusion
// ---------------------------------------------------------------------------

// USDOT 3985620 as stored: stale ACTIVE columns, census statusCode I, empty cargo list.
const fiftyTwoChecksRow = company({
  id: 'checks-investments',
  slug: '52-checks-investments-llc',
  name: '52 Checks & Investments LLC',
  headquarters: 'Lutz, FL',
  usdotNumber: '3985620',
  entityType: 'Carrier',
  serviceScope: 'interstate',
  authorityActive: true,
  usdotStatus: 'ACTIVE',
  fmcsaLastChecked: '2026-11-25T00:00:00.000Z',
  fmcsaRaw: {
    dotNumber: 3985620,
    legalName: '52 CHECKS & INVESTMENTS LLC',
    statusCode: 'I',
    cargoCarried: [],
    allowedToOperate: 'Y',
    carrierOperation: { carrierOperationDesc: 'Interstate' },
  },
});

test('(c) FL to NJ: inactive USDOT 3985620 "52 Checks & Investments LLC" is excluded', () => {
  // Same path as the directory: regulatory evidence, then the client payload.
  const applied = applyRegulatoryEvidenceToCompany({
    ...fiftyTwoChecksRow,
    householdGoodsCargoListed: householdGoodsCargoListedFromRaw(fiftyTwoChecksRow.fmcsaRaw),
  });
  assert.equal(applied.householdGoodsCargoListed, null);
  assert.equal(applied.usdotStatus, 'INACTIVE');
  assert.equal(applied.authorityActive, false);
  const [payload] = prepareCompaniesForDirectoryClient([applied]);
  assert.ok(payload);
  assert.equal(householdGoodsEvidence(payload, { interstate: true }), null);
  assert.equal(householdGoodsEvidence(payload, { interstate: false }), null);

  const mover = company({
    id: 'm',
    slug: 'tampa-household-movers',
    name: 'Tampa Household Movers',
    headquarters: 'Tampa, FL',
    serviceScope: 'interstate',
    usdotNumber: '5200002',
    authorityActive: true,
    usdotStatus: 'ACTIVE',
    householdGoodsCargoListed: true,
  });
  const tampa: UsZipPlace = { ...miami, zip: '33602', city: 'Tampa', lat: 27.9506, lng: -82.4572 };
  const ranked = rankMoversForPickup([payload, mover], tampa, null, { interstate: true });
  assert.deepEqual(ranked.map((m) => m.slug), ['tampa-household-movers']);
  assert.ok(!ranked.some((m) => /52 Checks/.test(m.name)));
});

test('52 Checks and City Wide Self-storage stay behind show-all', () => {
  const checks = company({
    id: 'checks',
    slug: '52-checks-investments-llc',
    name: '52 Checks & Investments LLC',
    headquarters: 'Lutz, FL',
    serviceScope: 'interstate',
    usdotNumber: '3985620',
    authorityActive: true,
    usdotStatus: 'ACTIVE',
    householdGoodsCargoListed: null,
  });
  const storage = company({
    id: 'storage',
    slug: 'city-wide-self-storage-llc',
    name: 'CITY WIDE SELF-STORAGE LLC',
    headquarters: 'Saint Petersburg, FL',
    serviceScope: 'intrastate',
    entityType: 'Moving Company',
    authorityActive: true,
  });
  const mover = company({
    id: 'mover',
    slug: 'tampa-household-movers',
    name: 'Tampa Household Movers',
    headquarters: 'Tampa, FL',
    serviceScope: 'interstate',
    usdotNumber: '5200002',
    authorityActive: true,
    usdotStatus: 'ACTIVE',
    householdGoodsCargoListed: true,
  });
  const florida = statePlaceForRoute('FL');
  assert.ok(florida);
  assert.ok(Number.isFinite(florida.lat));
  const ranked = rankMoversForPickup([checks, storage, mover], florida, null, {
    interstate: true,
    limit: 20,
  });
  assert.deepEqual(ranked.map((row) => row.slug), ['tampa-household-movers']);
  const interstatePools = collectShortlist([checks, mover], florida, null, { interstate: true, limit: 20 });
  assert.ok(interstatePools.hidden.some((row) => row.slug === '52-checks-investments-llc'));
  const sameState = collectShortlist([storage, mover], florida, null, { interstate: false, limit: 20 });
  assert.ok(!sameState.confirmed.some((row) => row.slug === 'city-wide-self-storage-llc'));
  assert.ok(sameState.hidden.some((row) => row.slug === 'city-wide-self-storage-llc'));
});

test('(b) missing or empty cargo list with active interstate authority is kept', () => {
  const missing = company({
    id: 'missing',
    slug: 'missing-cargo',
    name: 'Missing Cargo Moving',
    headquarters: 'Miami, FL',
    serviceScope: 'interstate',
    usdotNumber: '5200003',
    authorityActive: true,
    usdotStatus: 'ACTIVE',
    entityType: 'Carrier',
    services: ['Carrier'],
    householdGoodsCargoListed: null,
  });
  const emptyList = company({
    ...missing,
    id: 'empty',
    slug: 'empty-cargo',
    name: 'Empty Cargo Moving',
    usdotNumber: '5200004',
    householdGoodsCargoListed: householdGoodsCargoListedFromRaw({ cargoCarried: [] }),
  });
  const unknownFlag = company({
    ...missing,
    id: 'unknown',
    slug: 'unknown-authority-flag',
    name: 'Unknown Flag Moving',
    usdotNumber: '5200005',
    authorityActive: null,
    householdGoodsCargoListed: undefined,
  });
  assert.equal(emptyList.householdGoodsCargoListed, null);
  for (const c of [missing, emptyList]) {
    assert.equal(householdGoodsEvidence(c, { interstate: true }), 'active_operating_authority', c.slug);
    assert.equal(householdGoodsEvidence(c, { interstate: false }), 'active_operating_authority', c.slug);
  }
  // A USDOT number with an unknown authority flag is not active authority.
  assert.equal(householdGoodsEvidence(unknownFlag, { interstate: true }), null);
  assert.equal(householdGoodsEvidence(unknownFlag, { interstate: false }), null);
  const ranked = rankMoversForPickup([missing, emptyList, unknownFlag], miami, null, { interstate: true });
  assert.deepEqual(ranked.map((row) => row.slug), ['empty-cargo', 'missing-cargo']);
  const included = rankMoversForPickup([missing, emptyList, unknownFlag], miami, null, {
    interstate: true,
    includeUnconfirmed: true,
  });
  assert.equal(included.length, 3);
  assert.equal(included.find((row) => row.slug === 'unknown-authority-flag')?.householdGoodsEvidence, null);

  // Authority off, or no interstate authority on file, is not a fallback.
  const authorityOff = { ...missing, slug: 'authority-off', authorityActive: false };
  assert.equal(householdGoodsEvidence(authorityOff, { interstate: true }), null);
  const intrastateOnly = { ...missing, slug: 'intrastate-only', serviceScope: 'intrastate' as const };
  assert.equal(householdGoodsEvidence(intrastateOnly, { interstate: true }), null);
  assert.equal(householdGoodsEvidence(intrastateOnly, { interstate: false }), 'state_listed_local');
});

test('(a) a non-empty cargo list without household goods is excluded on every route', () => {
  const freight = company({
    id: 'freight',
    slug: 'freight-moving',
    name: 'Freight Moving Co',
    headquarters: 'Miami, FL',
    serviceScope: 'interstate',
    usdotNumber: '5200006',
    authorityActive: true,
    usdotStatus: 'ACTIVE',
    householdGoodsCargoListed: householdGoodsCargoListedFromRaw({
      _supplemental: { cargoCarried: [{ cargoClassDesc: 'General Freight' }, { cargoClassDesc: 'Motor Vehicles' }] },
    }),
  });
  assert.equal(freight.householdGoodsCargoListed, false);
  assert.equal(householdGoodsEvidence(freight, { interstate: true }), null);
  assert.equal(householdGoodsEvidence(freight, { interstate: false }), null);
  assert.equal(
    householdGoodsEvidence(freight, { interstate: false, localSlugs: new Set(['freight-moving']) }),
    null
  );
  const hhg = { ...freight, slug: 'hhg-moving', householdGoodsCargoListed: true };
  assert.equal(householdGoodsEvidence(hhg, { interstate: true }), 'fmcsa_cargo');
  assert.deepEqual(
    rankMoversForPickup([freight, hhg], miami, null, { interstate: true }).map((m) => m.slug),
    ['hhg-moving']
  );
});

test('FMCSA cargo without household goods, out of service, inactive, or authority off are excluded', () => {
  const base = {
    headquarters: 'Miami, FL',
    serviceScope: 'interstate' as const,
    usdotNumber: '1000100',
  };
  const property = company({ ...base, id: 'p', slug: 'p', name: 'Property Haulers Moving', householdGoodsCargoListed: false });
  const oos = company({ ...base, id: 'o', slug: 'o', name: 'OOS Moving', householdGoodsCargoListed: true, outOfService: true });
  const inactive = company({ ...base, id: 'i', slug: 'i', name: 'Inactive Moving', householdGoodsCargoListed: true, usdotStatus: 'INACTIVE' });
  const oosStatus = company({ ...base, id: 's', slug: 's', name: 'Status OOS Moving', householdGoodsCargoListed: true, usdotStatus: 'OUT OF SERVICE' });
  const noAuthority = company({ ...base, id: 'n', slug: 'n', name: 'No Authority Moving', householdGoodsCargoListed: true, authorityActive: false });
  const cafe = company({ ...base, id: 'c', slug: 'c', name: 'Miami Cafe', householdGoodsCargoListed: true });

  for (const c of [property, oos, inactive, oosStatus, noAuthority, cafe]) {
    assert.equal(householdGoodsEvidence(c, { interstate: true }), null, c.name);
  }
  assert.deepEqual(
    rankMoversForPickup([property, oos, inactive, oosStatus, noAuthority, cafe], miami, null, {
      interstate: true,
    }),
    []
  );
});

test('a reviewed SAFER household-goods snapshot confirms eligibility without a cargo list', () => {
  const avl = company({
    id: 'avl',
    slug: 'american-van-lines',
    name: 'American Van Lines',
    headquarters: 'Fort Lauderdale, FL',
    serviceScope: 'interstate',
    usdotNumber: '614506',
    coverage: 'All 50 States',
  });
  assert.equal(householdGoodsEvidence(avl, { interstate: true }), 'reviewed_safer');
  const outOfService = { ...avl, outOfService: true };
  assert.equal(householdGoodsEvidence(outOfService, { interstate: true }), null);
});

test('same-state routes keep state-listed local movers and county assignments, not bare USDOT records', () => {
  const local = company({
    id: 'l',
    slug: 'state-listed-local',
    name: 'Dade Local Moving',
    headquarters: 'Miami, FL',
    serviceScope: 'intrastate',
  });
  const assigned = company({
    id: 'a',
    slug: 'county-assigned',
    name: 'County Assigned Movers',
    headquarters: 'Miami, FL',
    serviceScope: 'interstate',
    usdotNumber: '7000700',
  });
  const bare = company({
    id: 'b',
    slug: 'bare-usdot',
    name: 'Bare USDOT Holdings',
    headquarters: 'Miami, FL',
    serviceScope: 'interstate',
    usdotNumber: '8000800',
    // A captured non-HHG cargo list: confirmed not a household-goods mover.
    householdGoodsCargoListed: false,
  });
  const localSlugs = new Set(['county-assigned']);

  assert.equal(householdGoodsEvidence(local, { interstate: false }), 'state_listed_local');
  assert.equal(householdGoodsEvidence(assigned, { interstate: false, localSlugs }), 'county_assignment');
  assert.equal(householdGoodsEvidence(bare, { interstate: false, localSlugs }), null);
  // No USDOT and no state listing: still nothing confirms household goods.
  const noRecord = company({ id: 'n', slug: 'n', name: 'No Record Moving', headquarters: 'Miami, FL' });
  assert.equal(householdGoodsEvidence(noRecord, { interstate: false }), null);
  const tagged = company({ id: 't', slug: 't', name: 'Tagged Moving', headquarters: 'Miami, FL', services: ['Local Mover'] });
  assert.equal(householdGoodsEvidence(tagged, { interstate: false }), 'state_listed_local');
  // Interstate needs federal household-goods evidence; state listings are not enough.
  assert.equal(householdGoodsEvidence(local, { interstate: true }), null);
  // Interstate: a USDOT number is not enough. With active authority on file, the temporary fallback applies.
  assert.equal(householdGoodsEvidence(assigned, { interstate: true, localSlugs }), null);
  // The fallback also needs the operating role: a Carrier or Carrier/Broker (001D).
  assert.equal(
    householdGoodsEvidence({ ...assigned, authorityActive: true }, { interstate: true, localSlugs }),
    null
  );
  assert.equal(
    householdGoodsEvidence(
      { ...assigned, authorityActive: true, entityType: 'Carrier' },
      { interstate: true, localSlugs }
    ),
    'active_operating_authority'
  );

  const ranked = rankMoversForPickup([bare, local, assigned], miami, null, {
    interstate: false,
    localSlugs,
  });
  assert.deepEqual(
    ranked.map((m) => m.slug).sort(),
    ['county-assigned', 'state-listed-local']
  );
});

test('FMCSA cargo-carried parsing: household goods, other cargo, or nothing captured', () => {
  assert.equal(
    householdGoodsCargoListedFromRaw({
      _supplemental: { cargoCarried: [{ cargoClassDesc: 'General Freight' }, { cargoClassDesc: 'Household Goods' }] },
    }),
    true
  );
  assert.equal(
    householdGoodsCargoListedFromRaw({ _supplemental: { cargoCarried: [{ cargoClassDesc: 'General Freight' }] } }),
    false
  );
  assert.equal(householdGoodsCargoListedFromRaw({ _supplemental: { cargoCarried: [] } }), null);
  assert.equal(householdGoodsCargoListedFromRaw(null), null);
  assert.equal(householdGoodsCargoListedFromRaw({ cargoCarried: [{ cargoClassDesc: 'HOUSEHOLD GOODS' }] }), true);
});

// ---------------------------------------------------------------------------
// 2. Proximity sort with deterministic fallback
// ---------------------------------------------------------------------------

function hhg(id: string, name: string, headquarters: string, extra: Partial<Company> = {}): Company {
  return company({
    id,
    slug: id,
    name,
    headquarters,
    serviceScope: 'interstate',
    usdotNumber: String(3000000 + [...id].reduce((sum, ch) => sum * 31 + ch.charCodeAt(0), 7) % 999999),
    householdGoodsCargoListed: true,
    authorityActive: true,
    ...extra,
  });
}

test('a ZIP pickup lists statewide movers closest first, not A to Z', () => {
  const movers = [
    hhg('a-tallahassee', 'A Capital Movers', 'Tallahassee, FL'),
    hhg('b-orlando', 'B Orlando Movers', 'Orlando, FL'),
    hhg('c-ftl', 'C Broward Movers', 'Fort Lauderdale, FL'),
    hhg('d-bartow', 'D Polk Movers', 'Bartow, FL'),
  ];
  const ranked = rankMoversForPickup(movers, miami, null, { interstate: true, order: 'proximity' });
  assert.deepEqual(
    ranked.map((m) => m.slug),
    ['c-ftl', 'd-bartow', 'b-orlando', 'a-tallahassee']
  );
  assert.ok(ranked.every((m) => m.coverageTier === 'state'));
  for (let i = 1; i < ranked.length; i += 1) {
    assert.ok((ranked[i - 1].pickupMiles ?? 0) <= (ranked[i].pickupMiles ?? 0));
  }
});

test('a county-seat headquarters gets a county-level distance; unknown places sort last by name', () => {
  // Bartow is the Polk County seat but not a market city.
  const bartow = pickupDistance(hhg('x', 'X Movers', 'Bartow, FL'), miami);
  assert.equal(bartow?.basis, 'county');
  assert.ok(bartow && bartow.miles > 100 && bartow.miles < 250);

  const ftl = pickupDistance(hhg('y', 'Y Movers', 'Fort Lauderdale, FL'), miami);
  assert.equal(ftl?.basis, 'city');

  const same = pickupDistance(hhg('z', 'Z Movers', 'Miami, FL'), miami);
  assert.deepEqual(same, { miles: 0, basis: 'city' });

  const movers = [
    hhg('zz-unknown', 'Zeta Movers', 'Nowhere Town, FL'),
    hhg('aa-unknown', 'Alpha Movers', 'Nowhere Village, FL'),
    hhg('orlando', 'Orlando Movers', 'Orlando, FL'),
  ];
  const ranked = rankMoversForPickup(movers, miami, null, { interstate: true });
  assert.deepEqual(
    ranked.map((m) => m.slug),
    ['orlando', 'aa-unknown', 'zz-unknown']
  );
  assert.equal(ranked[1]?.pickupMiles, null);
});

test('the order is stable for the same input in any input order', () => {
  const movers = [
    hhg('t1', 'Twin Movers', 'Orlando, FL'),
    hhg('t2', 'Twin Movers', 'Orlando, FL'),
    hhg('k', 'Keys Movers', 'Fort Lauderdale, FL'),
    hhg('u', 'Unknown Movers', 'Nowhere Town, FL'),
  ];
  const forward = rankMoversForPickup(movers, miami, null, { interstate: true }).map((m) => m.slug);
  const reversed = rankMoversForPickup([...movers].reverse(), miami, null, { interstate: true }).map(
    (m) => m.slug
  );
  assert.deepEqual(forward, reversed);
  assert.deepEqual(forward, ['k', 't1', 't2', 'u']);
});

test('a state-only pickup sorts by distance from the state center, then name', () => {
  const fl = statePlaceForRoute('FL')!;
  const movers = [
    hhg('c-ftl', 'C Broward Movers', 'Fort Lauderdale, FL'),
    hhg('a-tallahassee', 'A Capital Movers', 'Tallahassee, FL'),
    hhg('b-orlando', 'B Orlando Movers', 'Orlando, FL'),
  ];
  const ranked = rankMoversForPickup(movers, fl, null, { interstate: true, order: 'proximity' });
  assert.deepEqual(
    ranked.map((m) => m.slug),
    ['b-orlando', 'c-ftl', 'a-tallahassee']
  );
  assert.ok(ranked.every((m) => typeof m.pickupMiles === 'number'));
  const named = rankMoversForPickup(movers, fl, null, { interstate: true, order: 'name' });
  assert.deepEqual(named.map((m) => m.slug), ['a-tallahassee', 'b-orlando', 'c-ftl']);
});

test('miles show when the city resolves, including a county centroid', () => {
  assert.equal(formatPickupMiles(0), 'Same city as pickup');
  assert.equal(formatPickupMiles(0.4), 'Under 1 mi from pickup');
  assert.equal(formatPickupMiles(24.02), 'About 24 mi from pickup');
  assert.equal(formatPickupMiles(null), null);
  assert.equal(formatPickupMiles(undefined), null);
  assert.equal(formatPickupMiles(Number.NaN), null);

  const tampa = pickupDistance(hhg('tampa', 'Tampa Movers', 'Tampa, FL'), miami);
  assert.equal(tampa?.basis, 'county');
  assert.ok(tampa && tampa.miles > 0);

  const bartow = pickupDistance(hhg('bartow', 'Bartow Movers', 'Bartow, FL'), miami);
  assert.equal(bartow?.basis, 'county');
  assert.ok(bartow && bartow.miles > 0);

  const route = readFileSync('lib/home/resolve-route-from-zip.ts', 'utf8');
  assert.match(route, /Number\.isFinite\(company\.pickupMiles\)/);
  assert.doesNotMatch(route, /pickupDistanceBasis === 'city'/);
  const wizard = readFileSync('components/my-move-plan/my-move-plan-wizard.tsx', 'utf8');
  assert.match(wizard, /Miles not shown/);
});

// ---------------------------------------------------------------------------
// 3. Factual filters
// ---------------------------------------------------------------------------

test('serves-destination fact comes from HQ, listed counties, or stated coverage only', () => {
  assert.equal(servesStateOnFile(hhg('a', 'A Movers', 'Newark, NJ'), 'NJ'), true);
  assert.equal(
    servesStateOnFile(
      hhg('b', 'B Movers', 'Miami, FL', {
        coverage: 'Southeast',
        coverageCounties: [{ stateSlug: 'new-jersey', countySlug: 'essex' }],
      }),
      'NJ'
    ),
    true
  );
  assert.equal(servesStateOnFile(hhg('c', 'C Movers', 'Miami, FL', { coverage: 'East Coast' }), 'NJ'), true);
  assert.equal(servesStateOnFile(hhg('d', 'D Movers', 'Miami, FL', { coverage: 'Southeast' }), 'NJ'), false);
  assert.equal(servesStateOnFile(hhg('e', 'E Movers', 'Miami, FL', { coverage: 'Continental US' }), 'NJ'), true);
  assert.equal(servesStateOnFile(hhg('f', 'F Movers', 'Miami, FL', { coverage: 'Continental US' }), 'HI'), false);
  // A display-default coverage value is not a fact.
  assert.equal(
    servesStateOnFile(hhg('g', 'G Movers', 'Miami, FL', { coverage: 'Continental US', coverageListed: false }), 'NJ'),
    null
  );
  // A state-listed local mover does not serve another state through a coverage label.
  assert.equal(
    servesStateOnFile(
      company({ id: 'h', slug: 'h', name: 'H Local Moving', headquarters: 'Miami, FL', serviceScope: 'intrastate', coverage: 'East Coast' }),
      'NJ'
    ),
    false
  );
});

test('years on file and FMCSA complaints on file are null when not on file', () => {
  assert.equal(yearsOnFile(hhg('a', 'A', 'Miami, FL', { yearsInBusiness: 12 }), 2026), 12);
  assert.equal(yearsOnFile(hhg('b', 'B', 'Miami, FL', { foundedYear: 2019 }), 2026), 7);
  assert.equal(yearsOnFile(hhg('c', 'C', 'Miami, FL'), 2026), null);
  assert.equal(yearsOnFile(hhg('d', 'D', 'Miami, FL', { foundedYear: 2099 }), 2026), null);

  assert.equal(fmcsaComplaintsOnFile(hhg('e', 'E', 'Miami, FL', { fmcsaComplaints: 0 })), null);
  assert.equal(
    fmcsaComplaintsOnFile(hhg('f', 'F', 'Miami, FL', { fmcsaComplaints: 0, fmcsaLastChecked: '2026-12-01' })),
    null
  );
  assert.equal(
    fmcsaComplaintsOnFile(hhg('g', 'G', 'Miami, FL', { fmcsaComplaints: 3, fmcsaLastChecked: '2026-12-01' })),
    null
  );
  assert.equal(
    fmcsaComplaintsOnFile(
      hhg('h', 'H', 'Miami, FL', { fmcsaComplaints: 3, fmcsaComplaintsRecorded: true, usdotNumber: '1' })
    ),
    null
  );
  const retrievedAt = '2026-12-27T15:00:00.000Z';
  assert.equal(
    fmcsaComplaintsOnFile(
      hhg('i', 'I', 'Miami, FL', {
        usdotNumber: '77949',
        fmcsaComplaints: 214,
        fmcsaRaw: {
          totalComplaints: 214,
          _fmcsaComplaintEvidence: verifiedComplaintEvidence(4, retrievedAt),
        },
      })
    ),
    4
  );
  assert.equal(
    fmcsaComplaintsOnFile(
      hhg('j', 'J', 'Miami, FL', {
        usdotNumber: '70851',
        fmcsaComplaints: 0,
        fmcsaRaw: { _fmcsaComplaintEvidence: verifiedComplaintEvidence(0, retrievedAt) },
      })
    ),
    0
  );
});

function routeMover(slug: string, facts: Partial<HomeRouteMover>): HomeRouteMover {
  return {
    slug,
    name: slug,
    headquarters: 'Miami, FL',
    overallRating: 0,
    reviewCount: 0,
    reputationScore: 0,
    isVerified: false,
    usdotNumber: '',
    mcNumber: '',
    shortDescription: '',
    services: [],
    ...facts,
  };
}

test('filters only remove movers, keep order, and hide movers without the fact', () => {
  const list = [
    routeMover('near-old-clean', { servesDestinationState: true, yearsOnFile: 15, fmcsaComplaints: 0 }),
    routeMover('near-new', { servesDestinationState: true, yearsOnFile: 1, fmcsaComplaints: 0 }),
    routeMover('mid-complaints', { servesDestinationState: true, yearsOnFile: 8, fmcsaComplaints: 2 }),
    routeMover('mid-unknown', { servesDestinationState: null, yearsOnFile: null, fmcsaComplaints: null }),
    routeMover('far-no-dest', { servesDestinationState: false, yearsOnFile: 30, fmcsaComplaints: 0 }),
  ];

  assert.equal(countActiveShortlistFilters(DEFAULT_SHORTLIST_FILTERS), 0);
  assert.deepEqual(
    applyShortlistFilters(list, DEFAULT_SHORTLIST_FILTERS).map((m) => m.slug),
    list.map((m) => m.slug)
  );

  const dest = { ...DEFAULT_SHORTLIST_FILTERS, servesDestination: true };
  assert.deepEqual(
    applyShortlistFilters(list, dest).map((m) => m.slug),
    ['near-old-clean', 'near-new', 'mid-complaints']
  );

  const fivePlus = { ...DEFAULT_SHORTLIST_FILTERS, minYearsOnFile: '5' as const };
  assert.deepEqual(
    applyShortlistFilters(list, fivePlus).map((m) => m.slug),
    ['near-old-clean', 'mid-complaints', 'far-no-dest']
  );

  const tenPlus = { ...DEFAULT_SHORTLIST_FILTERS, minYearsOnFile: '10' as const };
  assert.deepEqual(
    applyShortlistFilters(list, tenPlus).map((m) => m.slug),
    ['near-old-clean', 'far-no-dest']
  );

  const clean = { ...DEFAULT_SHORTLIST_FILTERS, complaints: 'none' as const };
  assert.deepEqual(
    applyShortlistFilters(list, clean).map((m) => m.slug),
    ['near-old-clean', 'near-new', 'far-no-dest']
  );

  const all = { servesDestination: true, minYearsOnFile: '2' as const, complaints: 'none' as const };
  assert.equal(countActiveShortlistFilters(all), 3);
  assert.deepEqual(applyShortlistFilters(list, all).map((m) => m.slug), ['near-old-clean']);
});

test('the wizard offers the three factual filters and no score or ranking control', () => {
  const wizard = readFileSync('components/my-move-plan/my-move-plan-wizard.tsx', 'utf8');
  assert.match(wizard, /Serves my destination state/);
  assert.match(wizard, /data-filter="years-on-file"/);
  assert.match(wizard, /data-filter="fmcsa-complaints"/);
  assert.match(wizard, /They do not score or reorder/);
  assert.match(wizard, /Grouped local, then statewide, then national, then out of state/);
  assert.match(wizard, /National carriers are listed by name/);
  assert.match(wizard, /Order is not a ranking/);
  assert.doesNotMatch(wizard, /Active USDOT and operating authority on file/);
  assert.doesNotMatch(wizard, /sort by (score|rating|rank)/i);
});

// ---------------------------------------------------------------------------
// 4. Zero-review star hiding
// ---------------------------------------------------------------------------

test('zero-review companies do not get a star block', () => {
  assert.equal(hasDisplayableStarRating({ overallRating: 0, reviewCount: 0 }), false);
  assert.equal(hasDisplayableStarRating({ overallRating: 4.6, reviewCount: 0 }), false);
  assert.equal(hasDisplayableStarRating({ overallRating: 0, reviewCount: 12 }), false);
  assert.equal(hasDisplayableStarRating({ overallRating: null, reviewCount: null }), false);
  assert.equal(hasDisplayableStarRating({ overallRating: 4.3, reviewCount: 6510 }), false);
  const sourced = {
    overallRating: 4.6,
    reviewCount: 12,
    ratingProvenance: {
      applicable: true,
      source: 'google_places_api',
      sourceLabel: 'Google Places',
      observedAt: '2026-11-02T00:00:00.000Z',
      withheldReason: null,
    },
  };
  assert.equal(hasDisplayableStarRating(sourced), true);
  assert.equal(formatSourcedRating(sourced), '4.6 on Google Places, Nov 2, 2026');
  assert.equal(shortlistRatingLabel({ overallRating: 0, reviewCount: 0 }), 'Rating not available');
  assert.equal(shortlistRatingLabel({ overallRating: 4.3, reviewCount: 6510 }), 'Rating not available');
  assert.equal(shortlistRatingLabel({ overallRating: null, reviewCount: null }), 'Rating not available');
  assert.equal(
    shortlistRatingLabel({
      overallRating: 0,
      reviewCount: 0,
      ratingProvenance: { withheldReason: 'unsourced_seed', applicable: false },
    }),
    'Rating not available'
  );
});

test('every wizard star rating is behind the zero-review guard with a plain-text fallback', () => {
  const wizard = readFileSync('components/my-move-plan/my-move-plan-wizard.tsx', 'utf8');
  const stars = wizard.match(/<StarRating\b/g) ?? [];
  const guards = wizard.match(/hasDisplayableStarRating\(m\) \?/g) ?? [];
  const labels = wizard.match(/shortlistRatingLabel\(m\)/g) ?? [];
  assert.ok(stars.length >= 2);
  assert.equal(guards.length, stars.length);
  assert.equal(labels.length, stars.length);
  assert.equal(wizard.includes('No reviews yet'), false);
});

test('the household-goods chip shows both SAFER dates and stays off', () => {
  const json = JSON.parse(readFileSync('data/fmcsa/fl-nj-hhg-authority.json', 'utf8')) as {
    retrievedAt?: string;
  };
  assert.equal(HHG_AUTHORITY_SAFER_RETRIEVED_AT, json.retrievedAt);
  assert.equal(DEFAULT_SHORTLIST_FILTERS.householdGoodsAuthority, false);
  const wizard = readFileSync('components/my-move-plan/my-move-plan-wizard.tsx', 'utf8');
  assert.equal(
    HHG_AUTHORITY_FILTER_LABEL,
    'Has household-goods authority · SAFER audit 2026-12-23, FL/NJ SAFER 2026-12-27'
  );
  assert.match(wizard, /\['householdGoodsAuthority', HHG_AUTHORITY_FILTER_LABEL\]/);
  assert.equal(wizard.includes('fl-nj-hhg-authority.json'), false);
});
