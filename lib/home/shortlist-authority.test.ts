import assert from 'node:assert/strict';
import test from 'node:test';
import type { Company } from '@/types';
import {
  classifyShortlistAuthority,
  isActiveInterstateBroker,
  isActiveInterstateCarrier,
  type SaferLookup,
} from './shortlist-authority';
import { rankMoversForPickup } from './rank-movers-for-route';
import { statePlaceForRoute } from './state-route-place';
import {
  parseSaferHhgAuthority,
  type SaferHhgCategory,
  type SaferHhgEvidence,
} from '@/lib/fmcsa/safer-hhg-evidence';

/** Synthetic SAFER rows for tests only. Not reviewed snapshots. */
function syntheticLookup(
  rows: Record<
    string,
    {
      authorityText: string;
      status: string;
      lookupDate?: string | null;
      outOfServiceOrder?: 'no-order' | 'order' | null;
      outOfServiceDate?: string | null;
    }
  >
): SaferLookup {
  return (usdot) => {
    const row = rows[String(usdot ?? '')];
    if (!row) return null;
    const parsed = parseSaferHhgAuthority(row.authorityText, row.status);
    const evidence: SaferHhgEvidence = {
      usdot: String(usdot ?? ''),
      category: parsed.category,
      authorityText: row.authorityText,
      usdotStatus: parsed.usdotStatus,
      mcNumbers: ['1'],
      lookupDate: row.lookupDate === undefined ? '2026-12-23' : row.lookupDate,
      saferAsOf: '2026-12-20',
      url: `https://safer.fmcsa.dot.gov/query.asp?query_string=${usdot}`,
      outOfServiceOrder: row.outOfServiceOrder === undefined ? 'no-order' : row.outOfServiceOrder,
      outOfServiceDate: row.outOfServiceDate ?? null,
    };
    return evidence;
  };
}

function categoryOf(lookup: SaferLookup, usdot: string): SaferHhgCategory | 'missing' {
  return lookup(usdot)?.category ?? 'missing';
}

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

test('stored licensing flags that are all active do not pass without a SAFER result', () => {
  const active = company({ id: 'a', slug: 'active', name: 'Active Carrier', headquarters: 'Newark, NJ' });
  assert.equal(classifyShortlistAuthority(active).kind, 'active-carrier');
  assert.equal(isActiveInterstateCarrier(active), false);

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
    usdotNumber: '3001',
    entityType: 'Broker',
    services: ['Broker'],
    commonAuthorityStatus: 'N',
    brokerAuthorityStatus: 'A',
  });
  const lookup = syntheticLookup({
    '3001': {
      authorityText: 'Authorized for Broker of Household Goods.',
      status: 'ACTIVE',
    },
  });
  assert.equal(isActiveInterstateBroker(broker, lookup), true);
  assert.equal(isActiveInterstateCarrier(broker, lookup), false);
});

test('interstate SAFER rules cover order, property-only, forwarder, status, date, and both roles', () => {
  const lookup = syntheticLookup({
    '11': {
      authorityText:
        'Authorized for Motor Carrier of Household Goods and Motor Carrier of Property (Except Household Goods).',
      status: 'ACTIVE',
    },
    '12': {
      authorityText:
        'Authorized for Motor Carrier of Property (Except Household Goods) and Motor Carrier of Household Goods.',
      status: 'ACTIVE',
    },
    '13': {
      authorityText: 'Authorized for Motor Carrier of Property (Except Household Goods).',
      status: 'ACTIVE',
    },
    '14': {
      authorityText: 'Authorized for Freight Forwarder of Household Goods.',
      status: 'ACTIVE',
    },
    '15': {
      authorityText: 'Authorized for Motor Carrier of Household Goods.',
      status: 'NOT AUTHORIZED',
    },
    '16': {
      authorityText: 'Authorized for Motor Carrier of Household Goods.',
      status: 'OUT OF SERVICE',
    },
    '17': {
      authorityText: 'Authorized for Motor Carrier of Household Goods.',
      status: 'INACTIVE',
    },
    '18': {
      authorityText: 'Authorized for Motor Carrier of Household Goods.',
      status: 'ACTIVE',
      lookupDate: null,
    },
    '19': {
      authorityText: 'Authorized for Broker of Household Goods.',
      status: 'ACTIVE',
    },
    '20': {
      authorityText:
        'Authorized for Broker of Household Goods and Motor Carrier of Household Goods.',
      status: 'ACTIVE',
    },
  });

  const mover = (usdot: string) =>
    company({
      id: usdot,
      slug: `mover-${usdot}`,
      name: `Mover ${usdot}`,
      headquarters: 'Newark, NJ',
      usdotNumber: usdot,
    });

  assert.equal(isActiveInterstateCarrier(mover('11'), lookup), true);
  assert.equal(isActiveInterstateCarrier(mover('12'), lookup), true);
  assert.equal(isActiveInterstateCarrier(mover('13'), lookup), false);
  assert.equal(isActiveInterstateCarrier(mover('14'), lookup), false);
  assert.equal(isActiveInterstateCarrier(mover('15'), lookup), false);
  assert.equal(isActiveInterstateCarrier(mover('16'), lookup), false);
  assert.equal(isActiveInterstateCarrier(mover('17'), lookup), false);
  assert.equal(isActiveInterstateCarrier(mover('18'), lookup), false);
  assert.equal(categoryOf(lookup, '99'), 'missing');
  assert.equal(isActiveInterstateCarrier(mover('99'), lookup), false);
  assert.equal(isActiveInterstateBroker(mover('19'), lookup), true);
  assert.equal(isActiveInterstateCarrier(mover('19'), lookup), false);
  assert.equal(isActiveInterstateCarrier(mover('20'), lookup), true);
  assert.equal(isActiveInterstateBroker(mover('20'), lookup), false);
  assert.equal(lookup('20')?.category, 'hhg-carrier-broker');
});

test('interstate lists need household authority, active USDOT, and an explicit no-order result', () => {
  const lookup = syntheticLookup({
    '31': {
      authorityText: 'Authorized for Motor Carrier of Household Goods.',
      status: 'ACTIVE',
      outOfServiceOrder: 'no-order',
    },
    '32': {
      authorityText: 'Authorized for Motor Carrier of Household Goods.',
      status: 'INACTIVE',
      outOfServiceOrder: 'no-order',
    },
    '33': {
      authorityText: 'Authorized for Motor Carrier of Household Goods.',
      status: 'ACTIVE',
      outOfServiceOrder: 'order',
      outOfServiceDate: '2026-12-01',
    },
    '34': {
      authorityText: 'Authorized for Motor Carrier of Household Goods.',
      status: '',
      outOfServiceOrder: 'no-order',
    },
    '35': {
      authorityText: 'Authorized for Motor Carrier of Household Goods.',
      status: 'ACTIVE',
      outOfServiceOrder: null,
    },
    '36': {
      authorityText: 'Authorized for Broker of Household Goods.',
      status: 'ACTIVE',
      outOfServiceOrder: 'no-order',
    },
    '37': {
      authorityText: 'Authorized for Broker of Household Goods.',
      status: 'ACTIVE',
      outOfServiceOrder: null,
    },
  });
  const mover = (usdot: string) =>
    company({
      id: usdot,
      slug: `status-${usdot}`,
      name: `Status Mover ${usdot}`,
      headquarters: 'Newark, NJ',
      usdotNumber: usdot,
    });

  assert.equal(isActiveInterstateCarrier(mover('31'), lookup), true);
  assert.equal(isActiveInterstateCarrier(mover('32'), lookup), false);
  assert.equal(isActiveInterstateCarrier(mover('33'), lookup), false);
  assert.equal(isActiveInterstateCarrier(mover('34'), lookup), false);
  assert.equal(isActiveInterstateCarrier(mover('35'), lookup), false);
  assert.equal(isActiveInterstateBroker(mover('36'), lookup), true);
  assert.equal(isActiveInterstateBroker(mover('37'), lookup), false);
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

  const lookup = syntheticLookup({
    '4094266': { authorityText: 'Authorized for Broker of Household Goods.', status: 'ACTIVE' },
    '4024556': { authorityText: 'Authorized for Motor Carrier of Household Goods.', status: 'ACTIVE' },
    '6045': { authorityText: 'Authorized for Motor Carrier of Household Goods.', status: 'ACTIVE' },
    '117631': { authorityText: 'Authorized for Motor Carrier of Household Goods.', status: 'ACTIVE' },
  });
  assert.equal(isActiveInterstateCarrier(brokerOnly, lookup), false);
  assert.equal(isActiveInterstateBroker(brokerOnly, lookup), true);
  for (const carrier of carriers) {
    assert.equal(isActiveInterstateCarrier(carrier, lookup), true);
  }

  const rankedCarriers = rankMoversForPickup([brokerOnly, ...carriers], nj, null, {
    interstate: true,
    order: 'name',
    saferLookup: lookup,
  });
  const rankedBrokers = rankMoversForPickup([brokerOnly, ...carriers], nj, null, {
    interstate: true,
    order: 'name',
    role: 'broker',
    saferLookup: lookup,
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
    company({ id: '1', slug: 'carrier', name: 'A Carrier Movers', headquarters: 'Newark, NJ', usdotNumber: '1001' }),
    company({
      id: '2',
      slug: 'broker',
      name: 'B Broker Movers',
      headquarters: 'Newark, NJ',
      usdotNumber: '3001',
      entityType: 'Broker',
      services: ['Broker'],
      commonAuthorityStatus: 'N',
      brokerAuthorityStatus: 'A',
    }),
    company({
      id: '3',
      slug: 'inactive',
      name: 'C Inactive Movers',
      headquarters: 'Newark, NJ',
      usdotNumber: '1003',
      usdotCensusStatus: 'I',
    }),
    company({
      id: '4',
      slug: 'unknown',
      name: 'D Unknown Movers',
      headquarters: 'Newark, NJ',
      usdotNumber: '1004',
      authorityActive: null,
      commonAuthorityStatus: null,
      contractAuthorityStatus: null,
      brokerAuthorityStatus: null,
      usdotCensusStatus: null,
    }),
  ];
  const lookup = syntheticLookup({
    '1001': { authorityText: 'Authorized for Motor Carrier of Household Goods.', status: 'ACTIVE' },
    '3001': { authorityText: 'Authorized for Broker of Household Goods.', status: 'ACTIVE' },
    '1003': { authorityText: 'Authorized for Motor Carrier of Household Goods.', status: 'INACTIVE' },
  });
  const carriers = rankMoversForPickup(movers, nj, null, {
    interstate: true,
    order: 'name',
    saferLookup: lookup,
  });
  const brokers = rankMoversForPickup(movers, nj, null, {
    interstate: true,
    order: 'name',
    role: 'broker',
    saferLookup: lookup,
  });
  assert.deepEqual(carriers.map((mover) => mover.slug), ['carrier']);
  assert.deepEqual(brokers.map((mover) => mover.slug), ['broker']);
});
