import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COST_RANGE_DISCLAIMER,
  COST_RANGE_PROMPT,
  costBandForMiles,
  estimateMoveCostRange,
  formatCostRange,
} from './cost-range';

test('distance bands use the published cubic-foot rates', () => {
  assert.equal(costBandForMiles(0).id, 'short');
  assert.equal(costBandForMiles(299.9).id, 'short');
  assert.equal(costBandForMiles(300).id, 'regional');
  assert.equal(costBandForMiles(899.9).id, 'regional');
  assert.equal(costBandForMiles(900).id, 'long-haul');
  assert.equal(costBandForMiles(1499.9).id, 'long-haul');
  assert.equal(costBandForMiles(1500).id, 'cross-country');
  assert.equal(costBandForMiles(1999.9).id, 'cross-country');
  assert.equal(costBandForMiles(2000).id, 'cross-country-plus');
  assert.equal(costBandForMiles(299.9).lowPerCf, 2.5);
  assert.equal(costBandForMiles(300).highPerCf, 4);
  assert.equal(costBandForMiles(900).lowPerCf, 3.35);
  assert.equal(costBandForMiles(900).highPerCf, 3.9);
  assert.equal(costBandForMiles(1500).lowPerCf, 3.85);
  assert.equal(costBandForMiles(2000).highPerCf, 4.75);
});

test('ZIP3 distance picks the expected band and scales with volume', () => {
  const miami = estimateMoveCostRange(100, '10001', '33101');
  assert.ok(miami);
  assert.equal(miami.bandId, 'long-haul');
  assert.ok(miami.miles !== null && miami.miles >= 900 && miami.miles < 1500);
  assert.equal(miami.lowDollars, Math.round(100 * 3.35 * 1.5));
  assert.equal(miami.highDollars, Math.round(100 * 3.9 * 2.4));
  assert.equal(miami.summary, 'Based on typical long-distance rates for this volume and distance.');

  const doubled = estimateMoveCostRange(200, '10001', '33101');
  assert.ok(doubled);
  assert.equal(doubled.lowDollars, Math.round(200 * 3.35 * 1.5));
  assert.equal(doubled.highDollars, Math.round(200 * 3.9 * 2.4));

  const boston = estimateMoveCostRange(800, '10001', '02101');
  assert.equal(boston?.bandId, 'short');
  const chicago = estimateMoveCostRange(800, '10001', '60601');
  assert.equal(chicago?.bandId, 'regional');
  const denver = estimateMoveCostRange(800, '10001', '80202');
  assert.equal(denver?.bandId, 'cross-country');
  const losAngeles = estimateMoveCostRange(800, '10001', '90001');
  assert.equal(losAngeles?.bandId, 'cross-country-plus');
  assert.ok(losAngeles && losAngeles.miles !== null && losAngeles.miles >= 2000);
});

test('Hawaii and Alaska prefixes force the island band', () => {
  for (const zip of ['96701', '96813', '99501', '99601', '99701', '99801', '99901']) {
    const estimate = estimateMoveCostRange(10, zip, '10001');
    assert.equal(estimate?.bandId, 'island', zip);
    assert.equal(estimate?.lowDollars, Math.round(10 * 12 * 1.5));
    assert.equal(estimate?.highDollars, Math.round(10 * 15 * 2.4));
    assert.equal(estimate?.miles, null);
  }
});

test('missing, invalid, or unplaced ZIP codes show no range', () => {
  assert.equal(estimateMoveCostRange(100, '', '10001'), null);
  assert.equal(estimateMoveCostRange(100, '1000', '33101'), null);
  assert.equal(estimateMoveCostRange(100, '10001', 'abcde'), null);
  assert.equal(estimateMoveCostRange(100, '00000', '10001'), null);
  assert.equal(estimateMoveCostRange(Number.NaN, '10001', '33101'), null);
  assert.equal(estimateMoveCostRange(-1, '10001', '33101'), null);
});

test('displayed dollars use the published example format', () => {
  assert.equal(formatCostRange(4200, 8100), '$4,200 – $8,100');
  assert.match(COST_RANGE_PROMPT, /Enter pickup and delivery ZIP codes/);
  assert.match(COST_RANGE_DISCLAIMER, /independent research estimate, not a quote/);
});
