import assert from 'node:assert/strict';
import test from 'node:test';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import type { LocalCounty } from '@/lib/local-movers/types';
import type { Company } from '@/types';
import { readFileSync } from 'node:fs';
import { classifyMoverCoverage, rankMoversForPickup } from './rank-movers-for-route';
import { parseSaferHhgAuthority, type SaferHhgEvidence } from '@/lib/fmcsa/safer-hhg-evidence';

function syntheticCarrierLookup(usdots: string[]) {
  const allowed = new Set(usdots);
  return (usdot: string | null | undefined): SaferHhgEvidence | null => {
    const key = String(usdot ?? '');
    if (!allowed.has(key)) return null;
    const authorityText = 'Authorized for Motor Carrier of Household Goods.';
    const parsed = parseSaferHhgAuthority(authorityText, 'ACTIVE');
    return {
      usdot: key,
      category: parsed.category,
      authorityText,
      usdotStatus: parsed.usdotStatus,
      mcNumbers: ['1'],
      lookupDate: '2026-12-23',
      saferAsOf: '2026-12-20',
      url: `https://safer.fmcsa.dot.gov/query.asp?query_string=${key}`,
      outOfServiceOrder: 'no-order',
      outOfServiceDate: null,
    };
  };
}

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
    services: ['Carrier'],
    specialties: [],
    ratingBreakdown: { fiveStar: 0, fourStar: 0, threeStar: 0, twoStar: 0, oneStar: 0 },
    entityType: 'Carrier',
    authorityActive: true,
    outOfService: false,
    usdotCensusStatus: 'A',
    commonAuthorityStatus: 'A',
    contractAuthorityStatus: 'N',
    brokerAuthorityStatus: 'N',
    serviceScope: 'interstate',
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

  const ranked = rankMoversForPickup(movers, newark, essexNj, {
    interstate: true,
    limit: 10,
    saferLookup: syntheticCarrierLookup(['100', '400']),
  });
  const states = ranked.map((mover) => mover.headquarters);
  assert.deepEqual(ranked.map((mover) => mover.slug), ['newark-nj', 'national-tx']);
  assert.equal(states.some((hq) => /\b(DE|MA|VT)\b/.test(hq)), false);
  assert.equal(ranked[0]?.coverageTier, 'local');
  assert.equal(ranked[1]?.coverageTier, 'national');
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
  const ranked = rankMoversForPickup(movers, hoboken, null, {
    interstate: true,
    limit: 10,
    order: 'proximity',
    saferLookup: syntheticCarrierLookup(['100', '200']),
  });
  assert.deepEqual(ranked.map((mover) => mover.slug), ['zebra-hoboken', 'alpha-jersey-city']);
});

test('the shortlist says the order is not a ranking and stays open without sign-in', () => {
  const wizard = readFileSync('components/my-move-plan/my-move-plan-wizard.tsx', 'utf8');
  assert.match(wizard, /Order is not a ranking/);
  assert.match(wizard, /Continue to shortlist/);
  assert.match(wizard, /disabled=\{!fromPlace\}/);
  assert.doesNotMatch(wizard, /safer choice/i);
});
