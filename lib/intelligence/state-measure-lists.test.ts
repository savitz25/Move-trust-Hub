import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import network from '../../data/home/move-network-metrics-v1.json';
import type { MoveNetworkMetricsV1 } from '../metrics/move-network-metrics-v1';
import { buildMoveHomepageEvidenceInventory } from './move-home-evidence-inventory';
import { homepageMetric, STATE_MEASURE_LIST_DESTINATIONS, STATE_MEASURE_LISTS } from './state-measure-lists';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const inventory = buildMoveHomepageEvidenceInventory(network as unknown as MoveNetworkMetricsV1);
const lists = Object.values(STATE_MEASURE_LISTS);

test('each list shows exactly the homepage number of rows', () => {
  for (const list of lists) {
    const metric = homepageMetric(list.metricKey);
    assert.equal(typeof metric.value, 'number', list.metricKey);
    assert.equal(list.rows.length, metric.value, `${list.metricKey} rows vs homepage value`);
    assert.equal(new Set(list.rows.map((r) => r.key)).size, list.rows.length, `${list.metricKey} row keys are unique`);
    assert.ok(list.rows.every((r) => r.name && r.identifier), `${list.metricKey} rows have name and identifier`);
  }
});

test('expected homepage counts', () => {
  const counts = Object.fromEntries(lists.map((l) => [l.metricKey, l.rows.length]));
  assert.deepEqual(counts, {
    or_odot_authorized_hhg_list_rows: 113,
    nc_ncuc_hhg_c_number_identities: 362,
    ga_dps_hhg_mca_identities: 380,
    ma_dpu_hhg_certificate_identities: 308,
    nv_nta_hhg_cpcn_identities: 46,
  });
});

test('View now opens the list page for these measures, and the route exists', () => {
  for (const list of lists) {
    const measure = inventory.find((m) => m.key === list.metricKey);
    assert.ok(measure, list.metricKey);
    assert.equal(measure.destination, list.path);
    assert.equal(STATE_MEASURE_LIST_DESTINATIONS[list.metricKey], list.path);
    assert.ok(existsSync(join(root, 'app/(move)', list.path, 'page.tsx')), `route ${list.path}`);
  }
});

test('measures without acquired rows keep their state page destination', () => {
  const unchanged: Record<string, string> = {
    wa_utc_active_household_goods_directory_results: '/washington',
    wa_utc_household_goods_bulk_roster: '/washington',
    ny_dot_2026_hhg_bulletin_observations: '/new-york',
    ca_cal_t_household_mover_universe: '/california',
    tx_txdmv_household_goods_mover_universe: '/texas',
    oh_puco_hhg_certificate_universe: '/ohio',
    mn_hhg_permit_universe: '/minnesota',
    tn_intrastate_authority_universe: '/tennessee',
    nj_pmw_authority_roster: '/new-jersey',
  };
  for (const [key, destination] of Object.entries(unchanged)) {
    const measure = inventory.find((m) => m.key === key);
    if (measure) assert.equal(measure.destination, destination, key);
  }
});

test('lists label the grain and carry no lead-gen language', () => {
  const component = readFileSync(join(root, 'components/intelligence/StateMeasureListPage.tsx'), 'utf8');
  for (const list of lists) {
    const text = [list.title, list.description, list.grainLabel, ...list.doesNotCount, list.excludedNote ?? ''].join(' ');
    assert.match(text, /Not unique companies/);
    assert.match(text, /Not FMCSA interstate movers/);
    assert.match(text, /not a ranking|Not a ranking/);
    assert.doesNotMatch(text + component, /\b(get (a )?quotes?|free quote|request a quote|contact (this|a) mover|book now|best movers?|top[- ]rated|recommended movers?|hire)\b/i);
  }
});
