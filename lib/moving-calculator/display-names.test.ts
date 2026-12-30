import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFurnitureItem, furnitureItems } from '../../data/furniture';
import { formatItemDisplayName } from './display-names';

test('recliner sofas read as a single parenthetical, and old names still resolve', () => {
  assert.equal(
    formatItemDisplayName("Sofa, 3 Cushion (Recliner`S Built In)"),
    '3-Seat Sofa (recliners built in)'
  );
  assert.equal(
    formatItemDisplayName("Sofa, 2 Cushion Loveseat (Recliner's Built In)"),
    '2-Seat Loveseat Sofa (recliners built in)'
  );
  const legacy = findFurnitureItem("Sofa, 3 Cushion (Recliner`S Built In)");
  assert.equal(legacy?.volume, 75);
  assert.equal(findFurnitureItem("Sofa, 3 Cushion (Recliner's Built In)")?.volume, 75);
});

test('catalog display names have no doubled parentheses, backticks, odd apostrophes, or doubled spaces', () => {
  const bad = furnitureItems
    .map((item) => formatItemDisplayName(item.name))
    .filter((name) => name.includes('((') || name.includes('`') || name.includes("'S") || name.includes('  '));
  assert.deepEqual(bad, []);
});
