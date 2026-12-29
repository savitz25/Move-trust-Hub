import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { prepareCompaniesForDirectoryClient } from '@/lib/directory/directory-client-payload';
import { companiesForHomeRoute } from '@/lib/home/home-route-companies';
import { isContainedPublicCompany } from '@/lib/verification/identity-hold';
import type { Company } from '@/types';

function company(partial: Partial<Company> & Pick<Company, 'id' | 'slug' | 'name'>): Company {
  return {
    shortDescription: 'Listed mover',
    description: '',
    foundedYear: 2000,
    headquarters: 'Savannah, GA',
    website: '',
    usdotNumber: '1002003',
    mcNumber: 'MC-100200',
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

test('homepage shortlist containment runs before the client payload drops publicationState', () => {
  const publishable = company({ id: 'public', slug: 'public-mover', name: 'Public Mover' });
  const held = company({
    id: 'held',
    slug: 'stevens-worldwide',
    name: 'Stevens Worldwide Van Lines',
    usdotNumber: '72029',
  });
  const ingested = company({
    id: 'ingested',
    slug: 'ingested-mover',
    name: 'Ingested Mover',
    usdotNumber: '2003004',
    publicationState: 'INGESTED',
  });
  const preparedFirst = prepareCompaniesForDirectoryClient([publishable]);
  assert.equal(preparedFirst.filter(isContainedPublicCompany).length, 0);

  const kept = companiesForHomeRoute([ingested, held, publishable]);
  assert.deepEqual(kept.map((row) => row.slug), ['public-mover']);
  assert.equal(kept[0]?.publicationState, undefined);
  assert.equal(kept.some((row) => row.usdotNumber === '72029'), false);
});

test('both homepage route builders filter before preparing the client payload', () => {
  const source = readFileSync('lib/home/resolve-route-from-zip.ts', 'utf8');
  assert.equal(source.split('companiesForHomeRoute(await getUnifiedDirectoryCompanies())').length, 3);
  assert.equal(source.includes('prepareCompaniesForDirectoryClient'), false);
  assert.equal(source.includes('isContainedPublicCompany'), false);
});
