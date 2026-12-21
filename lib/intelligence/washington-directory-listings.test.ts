import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import network from '../../data/home/move-network-metrics-v1.json';
import type { MoveNetworkMetricsV1 } from '../metrics/move-network-metrics-v1';
import { buildMoveHomepageEvidenceInventory, HOMEPAGE_UNACQUIRED_ROSTER_KEYS } from './move-home-evidence-inventory';
import {
  WASHINGTON_DIRECTORY_GRAIN,
  washingtonDirectoryListing,
} from './washington-directory-listings';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const inventory = buildMoveHomepageEvidenceInventory(network as unknown as MoveNetworkMetricsV1);
const model = washingtonDirectoryListing();

test('Washington directory recollection keeps the homepage count and lists the collected rows', () => {
  const active = inventory.find((measure) => measure.key === 'wa_utc_active_household_goods_directory_results');
  const bulkMetric = (network as unknown as MoveNetworkMetricsV1).metrics.find((measure) => measure.key === 'wa_utc_household_goods_bulk_roster');
  assert.ok(active);
  assert.ok(bulkMetric);
  assert.equal(active.value, 284);
  assert.equal(active.destination, '/washington/directory');
  assert.equal(inventory.some((measure) => measure.key === 'wa_utc_household_goods_bulk_roster'), false);
  assert.equal(HOMEPAGE_UNACQUIRED_ROSTER_KEYS.has('wa_utc_household_goods_bulk_roster'), true);
  assert.equal(bulkMetric.value, null);
  assert.equal(model.acceptedHeaderCount, 284);
  assert.equal(model.listingCount, 276);
  assert.equal(model.rows.length, 276);
  assert.equal(model.distinctUtcIds, 269);
  assert.equal(model.pairedUtcIds, 7);
  assert.equal(model.grain, WASHINGTON_DIRECTORY_GRAIN);
  assert.match(model.grain, /UTC directory results/);
  assert.match(model.grain, /not unique companies/);
  assert.match(model.grain, /not FMCSA profiles/);
  assert.match(model.grain, /not a ranking/);
  assert.equal(model.rows.every((row) => row.name && row.utcId && row.status === 'Active'), true);
  assert.equal(new Set(model.rows.map((row) => row.resultIndex)).size, model.rows.length);
  assert.ok(existsSync(join(root, 'app/(move)/washington/directory/page.tsx')));
  assert.doesNotMatch(JSON.stringify(model), /\b(get (a )?quotes?|free quote|request a quote|contact (this|a) mover|book now|best movers?|top[- ]rated|recommended movers?|hire)\b/i);
});
