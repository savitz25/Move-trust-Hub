import assert from 'node:assert/strict';
import test from 'node:test';
import type { ConfirmedPlace } from '@/components/location/location-place-input';
import type { Company } from '@/types';
import { rankMoversForPickup } from './rank-movers-for-route';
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
import { statePlaceForRoute } from './state-route-place';
import { homeRouteQuery } from '@/lib/my-move-plan/route-query';
import { statePlaceFromText } from '@/lib/my-move-plan/prefill-place';

function company(partial: Partial<Company> & Pick<Company, 'id' | 'slug' | 'name' | 'headquarters'>): Company {
  return {
    shortDescription: '', description: '', foundedYear: 2000, website: '', usdotNumber: '', mcNumber: '',
    fmcsaSafetyRating: 'Not Rated', fmcsaComplaints: 0, fmcsaShipments: 0, bbbRating: 'NR',
    bbbAccredited: false, overallRating: 0, reviewCount: 0, reputationScore: 0, yearsInBusiness: 1,
    avgPricePerMove: 0, priceRange: '', coverage: 'Northeast', services: ['Carrier'], specialties: [],
    ratingBreakdown: { fiveStar: 0, fourStar: 0, threeStar: 0, twoStar: 0, oneStar: 0 },
    entityType: 'Carrier', authorityActive: true, outOfService: false, usdotCensusStatus: 'A',
    commonAuthorityStatus: 'A', contractAuthorityStatus: 'N', brokerAuthorityStatus: 'N',
    serviceScope: 'interstate',
    ...partial,
  } as Company;
}

const cityPlace = (zip: string | null, stateCode: string): ConfirmedPlace =>
  ({
    kind: 'city', label: 'X', city: 'X', stateCode, stateSlug: 'x', zip, moversHref: '/', countySlug: null,
    countyName: null,
  }) as ConfirmedPlace;

test('state codes become state-only route places', () => {
  const nj = statePlaceForRoute('nj');
  assert.equal(nj?.stateName, 'New Jersey');
  assert.equal(nj?.stateSlug, 'new-jersey');
  assert.equal(nj?.zip, '');
  assert.equal(nj?.city, '');
  assert.equal(statePlaceForRoute('ZZ'), null);
  assert.equal(statePlaceForRoute('New Jersey'), null);
  assert.equal(statePlaceForRoute(''), null);
});

test('ZIP pickups keep the ZIP route query unchanged', () => {
  assert.equal(homeRouteQuery(cityPlace('07030', 'NJ'), cityPlace('33101', 'FL')), 'from=07030&to=33101');
  assert.equal(homeRouteQuery(cityPlace('07030', 'NJ'), null), 'from=07030');
  assert.equal(homeRouteQuery(null, cityPlace('33101', 'FL')), null);
});

test('state-only pickups ask for the state shortlist', () => {
  const nj = statePlaceFromText('New Jersey');
  const fl = statePlaceFromText('FL');
  assert.equal(homeRouteQuery(nj, fl), 'fromState=NJ&toState=FL');
  assert.equal(homeRouteQuery(fl, nj), 'fromState=FL&toState=NJ');
  assert.equal(homeRouteQuery(nj, cityPlace('33101', 'FL')), 'fromState=NJ&to=33101');
  assert.equal(homeRouteQuery(nj, null), 'fromState=NJ');
  // A city that resolved without a ZIP still gets a state-level list.
  assert.equal(homeRouteQuery(cityPlace(null, 'TX'), null), 'fromState=TX');
});

test('an interstate state-only shortlist is non-empty and keeps interstate authority', () => {
  const nj = statePlaceForRoute('NJ')!;
  const movers = [
    company({ id: '1', slug: 'nj-interstate', name: 'B Jersey Interstate', headquarters: 'Newark, NJ', usdotNumber: '111' }),
    company({
      id: '2',
      slug: 'nj-local',
      name: 'A Jersey Local',
      headquarters: 'Trenton, NJ',
      serviceScope: 'intrastate',
      commonAuthorityStatus: 'N',
      authorityActive: null,
    }),
    company({ id: '3', slug: 'national', name: 'C National Van Line', headquarters: 'Dallas, TX', coverage: 'All 50 States', usdotNumber: '333' }),
    company({ id: '4', slug: 'pa-local', name: 'D Penn Local', headquarters: 'Philadelphia, PA', usdotNumber: '444' }),
  ];
  const ranked = rankMoversForPickup(movers, nj, null, {
    limit: 10,
    interstate: true,
    saferLookup: syntheticCarrierLookup(['111', '333']),
  });
  assert.deepEqual(ranked.map((m) => m.slug), ['nj-interstate', 'national']);
  assert.deepEqual(ranked.map((m) => m.coverageTier), ['state', 'national']);

  // In-state move keeps the intrastate mover.
  const inState = rankMoversForPickup(movers, nj, null, { limit: 10, interstate: false });
  assert.deepEqual(inState.map((m) => m.slug), ['nj-local', 'nj-interstate', 'national']);
});

test('a state-only shortlist stays in name order and omits non-movers', () => {
  const nj = statePlaceForRoute('NJ')!;
  const movers = [
    company({
      id: 'b',
      slug: 'b-movers',
      name: 'B Jersey Movers',
      headquarters: 'Newark, NJ',
      usdotNumber: '222',
    }),
    company({
      id: 'one',
      slug: 'one-movers',
      name: '1 St Moving CORP',
      headquarters: 'Howell, NJ',
      usdotNumber: '111',
    }),
    company({
      id: 'cafe',
      slug: 'nj-cafe',
      name: '1 Newark Cafe',
      headquarters: 'Newark, NJ',
      usdotNumber: '999',
    }),
    company({
      id: 'national',
      slug: 'national',
      name: 'A National Van Lines',
      headquarters: 'Dallas, TX',
      coverage: 'All 50 States',
      usdotNumber: '333',
    }),
  ];
  const ranked = rankMoversForPickup(movers, nj, null, {
    limit: 10,
    interstate: true,
    order: 'name',
    saferLookup: syntheticCarrierLookup(['111', '222', '333']),
  });
  assert.deepEqual(ranked.map((mover) => mover.slug), ['one-movers', 'b-movers', 'national']);
  assert.deepEqual(ranked.map((mover) => mover.coverageTier), ['state', 'state', 'national']);
});
