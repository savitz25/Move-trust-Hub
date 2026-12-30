import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifySearchQuery } from '@/lib/search/classify-intent';
import { matchCompanyIdentity } from '@/lib/search/match';
import type { Company } from '@/types';

function company(partial: Partial<Company> & Pick<Company, 'id' | 'slug' | 'name'>): Company {
  return {
    shortDescription: '',
    description: '',
    foundedYear: 2000,
    headquarters: 'Dallas, TX',
    website: '',
    usdotNumber: '',
    mcNumber: '',
    fmcsaLegalName: partial.name,
    fmcsaSafetyRating: 'Not Rated',
    fmcsaComplaints: 0,
    fmcsaShipments: 0,
    bbbRating: 'NR',
    bbbAccredited: false,
    overallRating: 0,
    reviewCount: 0,
    reputationScore: 0,
    yearsInBusiness: 10,
    avgPricePerMove: 0,
    priceRange: '',
    coverage: 'Continental US',
    services: ['Carrier'],
    specialties: [],
    ratingBreakdown: { fiveStar: 0, fourStar: 0, threeStar: 0, twoStar: 0, oneStar: 0 },
    isVerified: true,
    lastUpdated: '2026-01-01',
    publicationState: 'PUBLISHABLE',
    ...partial,
  };
}

const dotCarrier = company({
  id: 'dot-120905',
  slug: 'dot-carrier-120905',
  name: 'Dot Carrier 120905',
  usdotNumber: '120905',
  mcNumber: '999001',
});
const mcCarrier = company({
  id: 'mc-120905',
  slug: 'mc-carrier-87821',
  name: 'Mc Carrier 87821',
  usdotNumber: '87821',
  mcNumber: '120905',
});

function hit(raw: string, row: Company) {
  const classified = classifySearchQuery(raw);
  return matchCompanyIdentity(row, classified.companyQuery, {
    identifierDigits: classified.identifier?.digits,
    namespace: classified.identifier?.namespace ?? null,
  });
}

test('MC punctuation and USDOT punctuation stay in their own namespace', () => {
  for (const raw of ['MC: 120905', 'MC#120905', 'MC# 120905', 'MC-120905', 'MC 120905']) {
    const classified = classifySearchQuery(raw);
    assert.equal(classified.identifier?.namespace, 'MC', raw);
    assert.equal(classified.identifier?.digits, '120905', raw);
    assert.equal(hit(raw, mcCarrier)?.type, 'exact_mc', raw);
    assert.equal(hit(raw, dotCarrier), null, raw);
  }
  for (const raw of ['USDOT 120905', 'USDOT:120905', 'DOT#120905', 'DOT 120905']) {
    const classified = classifySearchQuery(raw);
    assert.equal(classified.identifier?.namespace, 'DOT', raw);
    assert.equal(classified.identifier?.digits, '120905', raw);
    assert.equal(hit(raw, dotCarrier)?.type, 'exact_usdot', raw);
    assert.equal(hit(raw, mcCarrier), null, raw);
  }
});
