import assert from 'node:assert/strict';
import test from 'node:test';
import { filterCompanies } from '@/lib/directory/filter-companies';
import type { Company } from '@/types';
import { normalizeRecordedCity, recordedCitiesMatch } from '@/lib/geo/place-spelling';

function company(partial: Partial<Company>): Company {
  return {
    id: partial.id ?? 'c1',
    slug: partial.slug ?? 'c1',
    name: partial.name ?? 'Example',
    shortDescription: '',
    description: '',
    headquarters: 'Boise, ID',
    website: '',
    usdotNumber: '123',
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
    coverage: 'Interstate',
    services: ['Carrier'],
    specialties: [],
    ratingBreakdown: { fiveStar: 0, fourStar: 0, threeStar: 0, twoStar: 0, oneStar: 0 },
    isVerified: true,
    lastUpdated: '2026-08-20',
    authorityActive: true,
    outOfService: false,
    entityType: 'Carrier',
    serviceScope: 'interstate',
    ...partial,
  };
}

test('city spelling folds whole tokens only', () => {
  assert.equal(normalizeRecordedCity('St. Petersburg'), 'SAINT PETERSBURG');
  assert.equal(normalizeRecordedCity('ST PETERSBURG'), 'SAINT PETERSBURG');
  assert.equal(normalizeRecordedCity('SAINT PETERSBURG'), 'SAINT PETERSBURG');
  assert.equal(normalizeRecordedCity('Ft. Lauderdale'), 'FORT LAUDERDALE');
  assert.equal(normalizeRecordedCity('FT LAUDERDALE'), 'FORT LAUDERDALE');
  assert.equal(normalizeRecordedCity('Port St. Lucie'), 'PORT SAINT LUCIE');
  assert.equal(normalizeRecordedCity('PORT SAINT LUCIE'), 'PORT SAINT LUCIE');
  assert.equal(normalizeRecordedCity('Mt. Pleasant'), 'MOUNT PLEASANT');
  assert.equal(normalizeRecordedCity('Pt. Charlotte'), 'PORT CHARLOTTE');
  assert.equal(normalizeRecordedCity('N. Miami Beach'), 'NORTH MIAMI BEACH');
  assert.equal(normalizeRecordedCity('S. Heights'), 'SOUTH HEIGHTS');
  assert.equal(normalizeRecordedCity('E. St. Louis'), 'EAST SAINT LOUIS');
  assert.equal(normalizeRecordedCity('W. Palm Bch.'), 'WEST PALM BEACH');
  assert.equal(normalizeRecordedCity('WEST PALM BEACH'), 'WEST PALM BEACH');
  assert.equal(normalizeRecordedCity('STONE'), 'STONE');
  assert.equal(normalizeRecordedCity('FORTUNE'), 'FORTUNE');
  assert.ok(recordedCitiesMatch('St. Petersburg', 'SAINT PETERSBURG'));
  assert.ok(recordedCitiesMatch('st petersburg', 'ST. PETERSBURG'));
  assert.ok(recordedCitiesMatch('Fort Lauderdale', 'FT LAUDERDALE'));
  assert.ok(recordedCitiesMatch('Port St. Lucie', 'PORT SAINT LUCIE'));
  assert.equal(recordedCitiesMatch('Tampa', 'Saint Petersburg'), false);
  assert.equal(recordedCitiesMatch('', 'Tampa'), false);
});

test('recorded headquarters filter matches spelling and keeps the record spelling, in name order', () => {
  const hall = company({
    id: 'hall',
    slug: 'hall',
    name: 'Hall Brothers Moving Company LLC',
    headquarters: 'SAINT PETERSBURG, FL',
  });
  const cityWide = company({
    id: 'citywide',
    slug: 'citywide',
    name: 'City Wide Self-storage LLC',
    headquarters: 'ST. PETERSBURG, FL',
  });
  const avenor = company({
    id: 'avenor',
    slug: 'avenor',
    name: 'Avenor CORP',
    headquarters: 'ST PETERSBURG, FL',
  });
  const other = company({
    id: 'other',
    slug: 'other',
    name: 'Tampa Mover',
    headquarters: 'TAMPA, FL',
  });
  const result = filterCompanies([avenor, other, hall, cityWide], {
    recordedHqCity: 'St. Petersburg',
    recordedHqState: 'FL',
  });
  assert.deepEqual(
    result.map((row) => row.name),
    ['Avenor CORP', 'City Wide Self-storage LLC', 'Hall Brothers Moving Company LLC'],
  );
  assert.deepEqual(
    result.map((row) => row.headquarters),
    ['ST PETERSBURG, FL', 'ST. PETERSBURG, FL', 'SAINT PETERSBURG, FL'],
  );

  const arrow = company({
    id: 'arrow',
    name: 'Arrow Moving Solutions',
    headquarters: 'FT LAUDERDALE, FL',
  });
  const dean = company({
    id: 'dean',
    name: 'Dean Delivers LLC',
    headquarters: 'FORT LAUDERDALE, FL',
  });
  const golden = company({
    id: 'golden',
    name: 'Goldengate Moving Services, INC',
    headquarters: 'FT. LAUDERDALE, FL',
  });
  const fort = filterCompanies([golden, arrow, dean], { recordedHqCity: 'fort lauderdale' });
  const ft = filterCompanies([golden, arrow, dean], { recordedHqCity: 'ft lauderdale' });
  assert.deepEqual(
    fort.map((row) => row.name),
    ['Arrow Moving Solutions', 'Dean Delivers LLC', 'Goldengate Moving Services, INC'],
  );
  assert.deepEqual(ft.map((row) => row.name), fort.map((row) => row.name));
  assert.equal(fort.find((row) => row.id === 'arrow')?.headquarters, 'FT LAUDERDALE, FL');
});
