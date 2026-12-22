import assert from 'node:assert/strict';
import test from 'node:test';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import type { LocalCounty } from '@/lib/local-movers/types';
import type { Company } from '@/types';
import { classifyMoverCoverage, rankMoversForPickup } from './rank-movers-for-route';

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
  assert.equal(ranked[1]?.coverageTier, 'national');
});
