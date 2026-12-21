import assert from 'node:assert/strict';
import { test } from 'node:test';
import network from '../../data/home/move-network-metrics-v1.json';
import type { MoveNetworkMetricsV1 } from '../metrics/move-network-metrics-v1';
import { buildMoveHomepageEvidenceInventory, HOMEPAGE_UNACQUIRED_ROSTER_KEYS } from './move-home-evidence-inventory';

const metrics = network as unknown as MoveNetworkMetricsV1;
const inventory = buildMoveHomepageEvidenceInventory(metrics);
const homeKeys = new Set(inventory.map((m) => m.key));

const REMOVED = [
  'nj_pmw_authority_roster',
  'ca_cal_t_household_mover_universe',
  'tx_txdmv_household_goods_mover_universe',
  'wa_utc_household_goods_bulk_roster',
  'oh_puco_hhg_certificate_universe',
  'mn_hhg_permit_universe',
  'tn_intrastate_authority_universe',
  'il_current_hhg_roster',
  'ny_current_hhg_roster',
];

test('the nine unacquired roster cards are not on the homepage inventory', () => {
  assert.deepEqual([...HOMEPAGE_UNACQUIRED_ROSTER_KEYS].sort(), [...REMOVED].sort());
  for (const key of REMOVED) {
    const metric = metrics.metrics.find((m) => m.key === key);
    assert.ok(metric, `${key} stays in the network metrics contract`);
    assert.equal(metric.value, null, `${key} still has no acquired value`);
    assert.equal(homeKeys.has(key), false, `${key} removed from homepage`);
  }
});

test('no other measure was removed', () => {
  const expected = metrics.metrics.filter((m) => !REMOVED.includes(m.key)).map((m) => m.key);
  assert.deepEqual(inventory.map((m) => m.key), expected);
  for (const key of ['wa_utc_active_household_goods_directory_results', 'ny_dot_2026_hhg_bulletin_observations', 'nj_operation_safe_move_novs_acquired', 'ca_bhgs_19237_citation_rows']) {
    assert.ok(homeKeys.has(key), `${key} stays on the homepage`);
  }
  assert.ok(inventory.every((m) => typeof m.value === 'number'), 'every remaining card has a number');
});

test('a removed key returns once it has a value', () => {
  const withValue = { ...metrics, metrics: metrics.metrics.map((m) => (m.key === 'mn_hhg_permit_universe' ? { ...m, value: 1 } : m)) };
  assert.ok(buildMoveHomepageEvidenceInventory(withValue as MoveNetworkMetricsV1).some((m) => m.key === 'mn_hhg_permit_universe'));
});
