import assert from 'node:assert/strict';
import test from 'node:test';
import { pickRepresentativeCityZip } from './city-zip';

test('big-city ZIPs use the named city, not a similarly named suburb', () => {
  const chicago = pickRepresentativeCityZip('Chicago', 'IL', [
    { name: 'North Chicago', zip: '60064', lat: '42.32', lng: '-87.84' },
    { name: 'Chicago', zip: '60605', lat: '41.87', lng: '-87.62' },
    { name: 'Chicago', zip: '60601', lat: '41.88', lng: '-87.62' },
  ]);
  assert.equal(chicago?.zip, '60601');

  const houston = pickRepresentativeCityZip('Houston', 'TX', [
    { name: 'Houston', zip: '77001', lat: '29.75', lng: '-95.36' },
    { name: 'Houston', zip: '77002', lat: '29.75', lng: '-95.36' },
  ]);
  assert.equal(houston?.zip, '77002');

  assert.equal(
    pickRepresentativeCityZip('New York', 'NY', [
      { name: 'New York', zip: '10001', lat: '40.75', lng: '-73.99' },
      { name: 'New York', zip: '10002', lat: '40.71', lng: '-73.98' },
    ])?.zip,
    '10001',
  );
  assert.equal(
    pickRepresentativeCityZip('Los Angeles', 'CA', [
      { name: 'Los Angeles', zip: '90012', lat: '34.06', lng: '-118.24' },
      { name: 'East Los Angeles', zip: '90022', lat: '34.02', lng: '-118.16' },
    ])?.zip,
    '90012',
  );
  assert.equal(
    pickRepresentativeCityZip('Philadelphia', 'PA', [
      { name: 'Philadelphia', zip: '19103', lat: '39.95', lng: '-75.17' },
      { name: 'Philadelphia', zip: '19104', lat: '39.96', lng: '-75.20' },
    ])?.zip,
    '19103',
  );
});

test('a city without an anchor still rejects a different place name', () => {
  const picked = pickRepresentativeCityZip('Boise', 'ID', [
    { name: 'Boise City', zip: '73933', lat: '36.73', lng: '-102.51' },
    { name: 'Boise', zip: '83702', lat: '43.61', lng: '-116.20' },
  ]);
  assert.equal(picked?.zip, '83702');
});
