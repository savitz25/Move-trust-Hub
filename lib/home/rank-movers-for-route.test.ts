import assert from 'node:assert/strict';
import test from 'node:test';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import type { LocalCounty } from '@/lib/local-movers/types';
import type { Company } from '@/types';
import { readFileSync } from 'node:fs';
import { classifyMoverCoverage, pickupDistance, rankMoversForPickup } from './rank-movers-for-route';

const newark: UsZipPlace = {
  zip: '07102',
  lat: 40.73,
  lng: -74.17,
  city: 'Newark',
  stateCode: 'NJ',
  stateName: 'New Jersey',
  stateSlug: 'new-jersey',
};

const essexNj: LocalCounty = {
  slug: 'essex',
  name: 'Essex County',
  stateCode: 'NJ',
  stateSlug: 'new-jersey',
  seat: 'Newark',
};

function company(partial: Partial<Company> & Pick<Company, 'id' | 'slug' | 'name' | 'headquarters'>): Company {
  return {
    shortDescription: '',
    description: '',
    foundedYear: 2000,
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
    yearsInBusiness: 1,
    avgPricePerMove: 0,
    priceRange: '',
    coverage: 'Northeast',
    services: [],
    specialties: [],
    ratingBreakdown: { fiveStar: 0, fourStar: 0, threeStar: 0, twoStar: 0, oneStar: 0 },
    // Fixtures default to FMCSA household-goods cargo on file; eligibility tests override it.
    householdGoodsCargoListed: true,
    ...partial,
  } as Company;
}

test('Essex in another state is not a Newark local mover', () => {
  const essexMa = company({
    id: 'ma',
    slug: 'essex-ma',
    name: 'Essex Mass Movers',
    headquarters: 'Essex, MA',
    serviceScope: 'intrastate',
  });
  assert.notEqual(classifyMoverCoverage(essexMa, newark, essexNj), 'local');
});

test('an interstate Newark plan keeps interstate authority and drops DE, MA, and VT', () => {
  const movers = [
    company({
      id: 'de',
      slug: 'wilmington-de',
      name: 'A Delaware Local',
      headquarters: 'Wilmington, DE',
      serviceScope: 'intrastate',
    }),
    company({
      id: 'ma',
      slug: 'boston-ma',
      name: 'B Boston Haulers',
      headquarters: 'Boston, MA',
      serviceScope: 'interstate',
      usdotNumber: '200',
    }),
    company({
      id: 'vt',
      slug: 'burlington-vt',
      name: 'C Vermont Movers',
      headquarters: 'Burlington, VT',
      usdotNumber: '300',
    }),
    company({
      id: 'nj-local',
      slug: 'jersey-city',
      name: 'Jersey City Intrastate',
      headquarters: 'Jersey City, NJ',
      serviceScope: 'intrastate',
    }),
    company({
      id: 'nj',
      slug: 'newark-nj',
      name: 'Newark Interstate Van',
      headquarters: 'Newark, NJ',
      serviceScope: 'interstate',
      usdotNumber: '100',
    }),
    company({
      id: 'national',
      slug: 'national-tx',
      name: 'National Texas Van Lines',
      headquarters: 'Dallas, TX',
      coverage: 'All 50 States',
      serviceScope: 'interstate',
      usdotNumber: '400',
    }),
  ];

  const ranked = rankMoversForPickup(movers, newark, essexNj, { interstate: true, limit: 10 });
  const states = ranked.map((mover) => mover.headquarters);
  assert.deepEqual(ranked.map((mover) => mover.slug), ['newark-nj', 'national-tx']);
  assert.equal(states.some((hq) => /\b(DE|MA|VT)\b/.test(hq)), false);
  assert.equal(ranked[0]?.coverageTier, 'local');
  assert.equal(ranked[1]?.coverageTier, 'outside');
});

const hoboken: UsZipPlace = {
  zip: '07030',
  lat: 40.744,
  lng: -74.0324,
  city: 'Hoboken',
  stateCode: 'NJ',
  stateName: 'New Jersey',
  stateSlug: 'new-jersey',
};

test('a ZIP route lists the closer household-goods mover first and drops non-movers', () => {
  const movers = [
    company({
      id: 'jc',
      slug: 'alpha-jersey-city',
      name: 'Alpha Jersey City Moving',
      headquarters: 'Jersey City, NJ',
      serviceScope: 'interstate',
      usdotNumber: '100',
    }),
    company({
      id: 'hob',
      slug: 'zebra-hoboken',
      name: 'Zebra Hoboken Van Lines',
      headquarters: 'Hoboken, NJ',
      serviceScope: 'interstate',
      usdotNumber: '200',
    }),
    company({
      id: 'cafe',
      slug: 'hoboken-cafe',
      name: 'Hoboken Cafe',
      headquarters: 'Hoboken, NJ',
      serviceScope: 'interstate',
      usdotNumber: '300',
    }),
    company({
      id: 'furn',
      slug: 'jersey-furniture',
      name: 'Jersey Furniture Store',
      headquarters: 'Jersey City, NJ',
      serviceScope: 'interstate',
      usdotNumber: '400',
    }),
  ];
  const ranked = rankMoversForPickup(movers, hoboken, null, { interstate: true, limit: 10, order: 'proximity' });
  assert.deepEqual(ranked.map((mover) => mover.slug), ['zebra-hoboken', 'alpha-jersey-city']);
});

test('the shortlist says the order is not a ranking and stays open without sign-in', () => {
  const wizard = readFileSync('components/my-move-plan/my-move-plan-wizard.tsx', 'utf8');
  assert.match(wizard, /Order is not a ranking/);
  assert.match(wizard, /Listed by name, not a ranking/);
  assert.match(wizard, /Other companies outside/);
  assert.match(wizard, /Continue to shortlist/);
  assert.match(wizard, /disabled=\{!fromPlace\}/);
  assert.doesNotMatch(wizard, /safer choice/i);
});

const orlando: UsZipPlace = {
  zip: '32801',
  lat: 28.5383,
  lng: -81.3792,
  city: 'Orlando',
  stateCode: 'FL',
  stateName: 'Florida',
  stateSlug: 'florida',
};

const orangeFl: LocalCounty = {
  slug: 'orange',
  name: 'Orange',
  stateCode: 'FL',
  stateSlug: 'florida',
  seat: 'Orlando',
};

test('Orange Park and Port Orange are not local to Orange County', () => {
  const park = company({
    id: 'park',
    slug: 'ambassador',
    name: 'Ambassador Van Lines INC',
    headquarters: 'ORANGE PARK, FL',
    serviceScope: 'interstate',
    usdotNumber: '295758',
  });
  const port = company({
    id: 'port',
    slug: 'cassady',
    name: 'Cassadys Moving Company',
    headquarters: 'PORT ORANGE, FL',
    serviceScope: 'interstate',
    usdotNumber: '862275',
  });
  const local = company({
    id: 'local',
    slug: '1776',
    name: '1776 Moving And Storage INC',
    headquarters: 'ORLANDO, FL',
    serviceScope: 'interstate',
    usdotNumber: '2303737',
  });
  assert.equal(classifyMoverCoverage(park, orlando, orangeFl), 'state');
  assert.equal(classifyMoverCoverage(port, orlando, orangeFl), 'state');
  assert.equal(classifyMoverCoverage(local, orlando, orangeFl), 'local');
  const parkMiles = pickupDistance(park, orlando);
  const portMiles = pickupDistance(port, orlando);
  assert.equal(typeof parkMiles?.miles, 'number');
  assert.equal(typeof portMiles?.miles, 'number');
  assert.ok((parkMiles?.miles ?? 0) > 50);
  assert.ok((portMiles?.miles ?? 0) > 20);
});

test('national is the reviewed van-line list, in name order, with no pickup-state company', () => {
  const united = company({
    id: 'united',
    slug: 'united-van-lines',
    name: 'United Van Lines',
    headquarters: 'Fenton, MO',
    usdotNumber: '077949',
    coverage: 'Northeast',
  });
  const atlas = company({
    id: 'atlas',
    slug: 'atlas-van-lines',
    name: 'Atlas Van Lines',
    headquarters: 'Evansville, IN',
    usdotNumber: '125550',
    coverage: 'Northeast',
  });
  const college = company({
    id: 'college',
    slug: '2-college-brothers',
    name: '2 College Brothers INC',
    headquarters: 'Gainesville, FL',
    coverage: 'All 50 States',
    usdotNumber: '222',
  });
  const nilson = company({
    id: 'nilson',
    slug: 'nilson',
    name: 'Nilson Van and Storage',
    headquarters: 'Savannah, GA',
    coverage: 'All 50 States',
    usdotNumber: '333',
  });
  const ranked = rankMoversForPickup(
    [united, nilson, college, atlas],
    orlando,
    orangeFl,
    { interstate: true, limit: 20 }
  );
  assert.deepEqual(
    ranked.filter((mover) => mover.coverageTier === 'national').map((mover) => mover.slug),
    ['atlas-van-lines', 'united-van-lines']
  );
  assert.equal(ranked.find((mover) => mover.slug === '2-college-brothers')?.coverageTier, 'state');
  assert.equal(ranked.find((mover) => mover.slug === 'nilson')?.coverageTier, 'outside');
  const bare = company({
    id: 'college-bare',
    slug: '2-college-brothers-bare',
    name: '2 College Brothers INC',
    headquarters: 'Gainesville',
    coverage: 'Northeast',
    usdotNumber: '444',
  });
  const bareRanked = rankMoversForPickup([bare], orlando, orangeFl, { interstate: true, limit: 5 });
  assert.equal(bareRanked[0]?.coverageTier, 'state');
  assert.equal(typeof bareRanked[0]?.pickupMiles, 'number');
});
