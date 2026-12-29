import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildMoveHomepageEvidenceInventory } from './move-home-evidence-inventory';
import { FDACS_LIST_GRAIN, FDACS_LIST_ROUTES, fdacsProfileHref, fdacsStatusLabel } from './florida-fdacs-routes';
import { loadMoveNetworkMetrics } from '@/lib/metrics/load-network-metrics';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

test('Florida FDACS homepage View now buttons open the registration lists', () => {
  const inventory = buildMoveHomepageEvidenceInventory(loadMoveNetworkMetrics());
  const byKey = new Map(inventory.map((measure) => [measure.key, measure]));
  for (const [key, href] of Object.entries(FDACS_LIST_ROUTES)) {
    assert.equal(byKey.get(key)?.destination, href);
    assert.equal(byKey.get(key)?.valueState, 'KNOWN');
  }
  assert.equal(byKey.get('florida_fdacs_im_registrations')?.value, 1314);
  assert.equal(byKey.get('florida_fdacs_im_active_registrations')?.value, 1099);
  assert.equal(byKey.get('florida_fdacs_mb_active_registrations')?.value, 26);
  assert.equal(byKey.get('florida_fdacs_verified_identity_links')?.value, 941);
  assert.equal(byKey.get('florida_public_contact_observations')?.destination, '/florida');
  assert.equal(byKey.get('florida_hq_publishable_profiles')?.destination, '/companies?hqState=FL');
});

test('a verified link points at a public company profile only', () => {
  assert.equal(fdacsProfileHref({ slug: 'gentletouch-moving-company', publicationState: 'PUBLISHABLE' }), '/companies/gentletouch-moving-company');
  assert.equal(fdacsProfileHref({ slug: 'kept-internal', publicationState: 'INGESTED' }), null);
  assert.equal(fdacsProfileHref({ slug: '../admin', publicationState: 'PUBLISHABLE' }), null);
  assert.equal(fdacsProfileHref(null), null);
});

test('a stored active FDACS status is never shown as current past its expiration date', () => {
  const now = new Date('2026-12-29T17:00:00Z');
  const label = (status: string | null, expirationDate: string | null) =>
    fdacsStatusLabel({ status, expirationDate, retrievedAt: '2026-08-21T17:11:52Z' }, now);
  assert.equal(label('active', '2027-02-26'), 'Current as of last source check');
  assert.equal(label('active', '2026-10-01'), 'Term ended, renewal needs verification');
  assert.equal(label('active', '2026-01-01'), 'Expired');
  assert.equal(label('active', null), 'Not confirmed');
  assert.equal(label(' ', '2027-02-26'), 'Not confirmed');
  assert.equal(label('revoked', '2027-02-26'), 'Revoked');
});

test('FDACS list pages state the registration grain and do not sell quotes', () => {
  const list = readFileSync(join(root, 'components/intelligence/FloridaFdacsRegistrationList.tsx'), 'utf8');
  const routes = readFileSync(join(root, 'lib/intelligence/florida-fdacs-routes.ts'), 'utf8');
  assert.match(routes, new RegExp(FDACS_LIST_GRAIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(list, /FDACS_LIST_GRAIN/);
  assert.doesNotMatch(list, /get quotes|lead form|request a quote/i);
  assert.match(readFileSync(join(root, 'app/(move)/florida/registrations/page.tsx'), 'utf8'), /status=active/);
  assert.match(readFileSync(join(root, 'app/(move)/florida/moving-brokers/page.tsx'), 'utf8'), /florida_fdacs_mb_active_registrations/);
  assert.match(readFileSync(join(root, 'app/(move)/florida/verified-links/page.tsx'), 'utf8'), /florida_fdacs_verified_identity_links/);
});
