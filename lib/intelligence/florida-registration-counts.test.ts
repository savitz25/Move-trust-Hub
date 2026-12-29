import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  countCredentialCurrency,
  CREDENTIAL_COUNT_GROUPS,
  resolveCredentialCurrency,
} from '@/lib/credentials/credential-currency';
import { loadMoveNetworkMetrics } from '@/lib/metrics/load-network-metrics';
import { floridaRegistrationCurrency } from '@/lib/state-hhg/fl/profile-presentation';
import { countPublishedCountyCredentials } from './county-credential-counts';
import { fdacsStatusLabel } from './florida-fdacs-routes';
import { countFloridaRegistrations, readFloridaRegistrationCounts } from './florida-registration-counts';
import { withFloridaRegistrationCounts } from './florida-registration-measures';
import { buildMoveHomepageEvidenceInventory } from './move-home-evidence-inventory';

const NOW = new Date('2026-12-29T17:00:00Z');
const READ = '2026-08-21T03:29:40Z';
const IM = 'intrastate_mover_registration';

function row(
  status: string | null,
  expiration_date: string | null,
  retrieved_at: string | null = READ,
  authority_type = IM,
) {
  return { authority_type, status, expiration_date, retrieved_at };
}

const ROWS = [
  row('active', '2027-02-26'),
  row('active', '2026-12-29'), // last day of the term
  row('active', '2026-12-28'), // ended yesterday
  row('active', '2026-08-19'), // ended before the source was read
  row('active', null), // missing expiration date
  row('active', '2027-02-26', null), // missing read date
  row('active', '2027-02-26', '2025-12-01T00:00:00Z'), // stale source read
  row('expired', '2025-01-01'),
  row('expired', '2027-02-26'), // status contradicts the date
  row('revoked', '2027-02-26'),
  row('active', '2027-02-26', READ, 'intrastate_hhg_broker'),
  row('active', '2026-10-01', READ, 'intrastate_hhg_broker'),
];

test('every registration lands in exactly one group and movers never mix with brokers', () => {
  const { movers, brokers } = countFloridaRegistrations(ROWS, NOW);
  assert.deepEqual(movers, {
    total: 10,
    current: 2,
    renewalVerificationRequired: 1,
    expired: 2,
    notInForce: 1,
    unknown: 4,
  });
  assert.deepEqual(brokers, {
    total: 2,
    current: 1,
    renewalVerificationRequired: 1,
    expired: 0,
    notInForce: 0,
    unknown: 0,
  });
  for (const counts of [movers, brokers]) {
    assert.equal(CREDENTIAL_COUNT_GROUPS.reduce((sum, g) => sum + counts[g.key], 0), counts.total);
  }
});

test('a count agrees with the status shown on each registration', () => {
  const movers = ROWS.filter((r) => r.authority_type === IM);
  const shown = movers.filter(
    (r) =>
      fdacsStatusLabel(
        { status: r.status, expirationDate: r.expiration_date, retrievedAt: r.retrieved_at },
        NOW,
      ) === 'Current as of last source check',
  );
  assert.equal(shown.length, countFloridaRegistrations(ROWS, NOW).movers.current);
});

test('a registration leaves the current count at midnight in Florida', () => {
  const rows = [row('active', '2026-12-29')];
  const at = (iso: string) => countFloridaRegistrations(rows, new Date(iso)).movers;
  assert.equal(at('2026-12-30T04:59:00Z').current, 1);
  assert.equal(at('2026-12-30T05:01:00Z').current, 0);
  assert.equal(at('2026-12-30T05:01:00Z').renewalVerificationRequired, 1);
});

test('stale, future and contradictory source records are not confirmed', () => {
  const currency = (status: string, expires: string, read: string) =>
    floridaRegistrationCurrency({ status, expiration_date: expires, retrieved_at: read }, NOW).currency;
  assert.equal(currency('active', '2027-06-01', '2025-12-29T17:00:00Z'), 'current');
  assert.equal(currency('active', '2027-06-01', '2025-12-28T17:00:00Z'), 'unknown');
  assert.equal(currency('active', '2027-06-01', '2027-01-15T00:00:00Z'), 'unknown');
  assert.equal(currency('expired', '2027-06-01', READ), 'unknown');
  assert.equal(currency('expired', '2026-01-01', READ), 'expired');
});

test('county counts use the profile rule, so MV802, MV1108 and MV3 are not counted as current', () => {
  const county = (expiration_date: string) => ({
    normalized_status: 'LICENSED',
    source_status: 'LICENSED',
    expiration_date,
    retrieved_at: '2026-08-21T17:36:35Z',
  });
  const counts = countPublishedCountyCredentials(
    'pbc-consumer-affairs-moving-business-permit',
    [county('2014-07-15'), county('2025-05-30'), county('2025-05-31'), county('2027-05-31')],
    NOW,
  );
  assert.equal(counts.total, 4);
  assert.equal(counts.expired, 3);
  assert.equal(counts.current, 1);
});

type Page = { data: unknown[] | null; count: number | null; error: { message: string } | null };
function fakeDb(respond: (from: number, to: number) => Page) {
  const query = {
    select: () => query,
    eq: () => query,
    in: () => query,
    order: () => query,
    range: async (from: number, to: number) => respond(from, to),
  };
  return { from: () => query };
}

test('reads past the 1,000-row page limit and refuses a failed or partial read', async () => {
  const many = Array.from({ length: 1340 }, () => row('active', '2027-02-26'));
  const full = await readFloridaRegistrationCounts(
    fakeDb((from, to) => ({ data: many.slice(from, to + 1), count: many.length, error: null })),
    NOW,
  );
  assert.equal(full.movers.current, 1340);

  const refused: Array<(from: number, to: number) => Page> = [
    () => ({ data: null, count: null, error: { message: 'timeout' } }),
    (from) => ({ data: from ? [] : many.slice(0, 1000), count: 1340, error: null }),
    () => ({ data: [], count: 0, error: null }),
  ];
  for (const respond of refused) {
    await assert.rejects(readFloridaRegistrationCounts(fakeDb(respond), NOW));
  }
});

test('the evidence page shows the current count, not the stored active count', () => {
  const stored = buildMoveHomepageEvidenceInventory(loadMoveNetworkMetrics());
  const counts = countFloridaRegistrations(ROWS, NOW);
  const byKey = new Map(withFloridaRegistrationCounts(stored, counts).map((m) => [m.key, m]));
  const movers = byKey.get('florida_fdacs_im_active_registrations');
  assert.equal(movers?.value, 2);
  assert.match(movers?.label ?? '', /current as of last source check/);
  assert.match(movers?.description ?? '', /renewal needs verification: 1/);
  assert.equal(byKey.get('florida_fdacs_im_registrations')?.value, 10);
  assert.equal(byKey.get('florida_fdacs_mb_active_registrations')?.value, 1);
  assert.equal(withFloridaRegistrationCounts(stored, null), stored);
});

test('no public measure calls a stored or listed status active without saying when', () => {
  for (const measure of buildMoveHomepageEvidenceInventory(loadMoveNetworkMetrics())) {
    if (!/\bactive\b/i.test(measure.label)) continue;
    assert.match(measure.label, /when last checked|stored|list$/, measure.key);
  }
});

test('public count surfaces do not count a stored active status themselves', () => {
  for (const file of [
    'lib/intelligence/florida-snapshot.ts',
    'lib/intelligence/county-snapshot.ts',
    'lib/intelligence/florida-registration-counts.ts',
    'components/intelligence/FloridaMoveIntelligence.tsx',
  ]) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /eq\('status', 'active'\)|active rows/, file);
  }
});

test('an empty list counts nothing', () => {
  assert.equal(countCredentialCurrency([]).total, 0);
  assert.equal(resolveCredentialCurrency({ inForceStatuses: ['ACTIVE'] }, NOW).currency, 'unknown');
});
