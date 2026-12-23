import assert from 'node:assert/strict';
import test from 'node:test';
import type { Company } from '@/types';
import {
  classifyShortlistAuthority,
  isActiveInterstateBroker,
  isActiveInterstateCarrier,
} from './shortlist-authority';
import { rankMoversForPickup } from './rank-movers-for-route';
import { statePlaceForRoute } from './state-route-place';

function company(partial: Partial<Company> & Pick<Company, 'id' | 'slug' | 'name' | 'headquarters'>): Company {
  return {
    shortDescription: '',
    description: '',
    foundedYear: 2000,
    website: '',
    usdotNumber: '123456',
    mcNumber: '654321',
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

test('an active interstate carrier needs stored carrier authority, not just a USDOT number', () => {
  const active = company({ id: 'a', slug: 'active', name: 'Active Carrier', headquarters: 'Newark, NJ' });
  assert.equal(isActiveInterstateCarrier(active), true);

  const numberedOnly = company({
    id: 'n',
    slug: 'numbered',
    name: 'Numbered Only Movers',
    headquarters: 'Newark, NJ',
    authorityActive: null,
    usdotCensusStatus: null,
    commonAuthorityStatus: null,
    contractAuthorityStatus: null,
    brokerAuthorityStatus: null,
    usdotNumber: '999999',
    mcNumber: '888888',
  });
  assert.equal(classifyShortlistAuthority(numberedOnly).kind, 'unknown');
  assert.equal(isActiveInterstateCarrier(numberedOnly), false);
});

test('broker-only companies are brokers, not carriers', () => {
  const broker = company({
    id: 'b',
    slug: 'broker',
    name: 'Garden State Broker',
    headquarters: 'Newark, NJ',
    entityType: 'Broker',
    services: ['Broker'],
    commonAuthorityStatus: 'N',
    brokerAuthorityStatus: 'A',
  });
  assert.equal(isActiveInterstateBroker(broker), true);
  assert.equal(isActiveInterstateCarrier(broker), false);
});

test('inactive, revoked, and census-inactive companies are left out', () => {
  assert.equal(
    classifyShortlistAuthority(
      company({
        id: 'i',
        slug: 'inactive',
        name: 'Inactive Movers',
        headquarters: 'Newark, NJ',
        authorityActive: false,
      })
    ).kind,
    'inactive'
  );
  assert.equal(
    classifyShortlistAuthority(
      company({
        id: 'r',
        slug: 'revoked',
        name: 'Revoked Movers',
        headquarters: 'Newark, NJ',
        revocationDate: '2024-01-01',
      })
    ).kind,
    'inactive'
  );
  assert.equal(
    classifyShortlistAuthority(
      company({
        id: 'c',
        slug: 'census-inactive',
        name: 'Census Inactive Movers',
        headquarters: 'Newark, NJ',
        usdotCensusStatus: 'I',
      })
    ).kind,
    'inactive'
  );
});

test('a Cherry Hill broker-only record stays off the carrier list', () => {
  const nj = statePlaceForRoute('NJ')!;
  const brokerOnly = company({
    id: 'ab',
    slug: 'cherry-hill-broker',
    name: 'Cherry Hill Broker Services',
    headquarters: 'CHERRY HILL, NJ',
    usdotNumber: '4094266',
    mcNumber: '1560398',
    entityType: 'Broker',
    services: ['Broker'],
    authorityActive: true,
    outOfService: false,
    usdotCensusStatus: 'A',
    commonAuthorityStatus: 'N',
    contractAuthorityStatus: 'N',
    brokerAuthorityStatus: 'A',
    serviceScope: 'interstate',
  });
  const carriers = [
    company({
      id: '101',
      slug: 'wallington-carrier',
      name: 'Wallington Interstate Carrier',
      headquarters: 'WALLINGTON, NJ',
      usdotNumber: '4024556',
      entityType: 'Carrier',
      services: ['Carrier'],
      commonAuthorityStatus: 'A',
      contractAuthorityStatus: 'N',
      brokerAuthorityStatus: 'N',
    }),
    company({
      id: 'santini',
      slug: 'dayton-carrier',
      name: 'Dayton Moving and Storage',
      headquarters: 'DAYTON, NJ',
      usdotNumber: '6045',
      entityType: 'Carrier',
      services: ['Carrier'],
      commonAuthorityStatus: 'A',
      contractAuthorityStatus: 'A',
      brokerAuthorityStatus: 'N',
    }),
    company({
      id: 'fazio',
      slug: 'ramsey-carrier',
      name: 'Ramsey Moving and Storage',
      headquarters: 'RAMSEY, NJ',
      usdotNumber: '117631',
      entityType: 'Carrier',
      services: ['Carrier'],
      commonAuthorityStatus: 'A',
      contractAuthorityStatus: 'N',
      brokerAuthorityStatus: 'N',
    }),
  ];

  assert.equal(classifyShortlistAuthority(brokerOnly).kind, 'active-broker');
  assert.equal(isActiveInterstateCarrier(brokerOnly), false);
  assert.equal(isActiveInterstateBroker(brokerOnly), true);
  for (const carrier of carriers) {
    assert.equal(isActiveInterstateCarrier(carrier), true);
  }

  const rankedCarriers = rankMoversForPickup([brokerOnly, ...carriers], nj, null, {
    interstate: true,
    order: 'name',
  });
  const rankedBrokers = rankMoversForPickup([brokerOnly, ...carriers], nj, null, {
    interstate: true,
    order: 'name',
    role: 'broker',
  });
  assert.deepEqual(
    rankedCarriers.map((mover) => mover.slug),
    ['dayton-carrier', 'ramsey-carrier', 'wallington-carrier']
  );
  assert.deepEqual(rankedBrokers.map((mover) => mover.slug), ['cherry-hill-broker']);
});

test('the interstate shortlist keeps active carriers and separates brokers', () => {
  const nj = statePlaceForRoute('NJ')!;
  const movers = [
    company({ id: '1', slug: 'carrier', name: 'A Carrier', headquarters: 'Newark, NJ' }),
    company({
      id: '2',
      slug: 'broker',
      name: 'B Broker',
      headquarters: 'Newark, NJ',
      entityType: 'Broker',
      services: ['Broker'],
      commonAuthorityStatus: 'N',
      brokerAuthorityStatus: 'A',
    }),
    company({
      id: '3',
      slug: 'inactive',
      name: 'C Inactive',
      headquarters: 'Newark, NJ',
      usdotCensusStatus: 'I',
    }),
    company({
      id: '4',
      slug: 'unknown',
      name: 'D Unknown',
      headquarters: 'Newark, NJ',
      authorityActive: null,
      commonAuthorityStatus: null,
      contractAuthorityStatus: null,
      brokerAuthorityStatus: null,
      usdotCensusStatus: null,
    }),
  ];
  const carriers = rankMoversForPickup(movers, nj, null, { interstate: true, order: 'name' });
  const brokers = rankMoversForPickup(movers, nj, null, {
    interstate: true,
    order: 'name',
    role: 'broker',
  });
  assert.deepEqual(carriers.map((mover) => mover.slug), ['carrier']);
  assert.deepEqual(brokers.map((mover) => mover.slug), ['broker']);
});
