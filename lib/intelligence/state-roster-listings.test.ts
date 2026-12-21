import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coloradoPermitListing } from './colorado-permit-listings';
import { buildMoveHomepageEvidenceInventory, HOMEPAGE_UNACQUIRED_ROSTER_KEYS } from './move-home-evidence-inventory';
import { NY_BULLETIN_OBSERVATION_HEADER, newYorkBulletinListings } from './new-york-bulletin-listings';
import { pennsylvaniaOperatorListings } from './pennsylvania-operator-listings';
import { STATE_LISTING_GRAIN } from './state-roster-listing';
import { virginiaHouseholdGoodsListings } from './virginia-household-goods-listings';
import { virginiaPropertyCarrierListings } from './virginia-property-listings';
import { loadMoveNetworkMetrics } from '../metrics/load-network-metrics';

const inventory = buildMoveHomepageEvidenceInventory(loadMoveNetworkMetrics());
const byKey = Object.fromEntries(inventory.map((row) => [row.key, row]));

test('homepage View now destinations open the acquired state lists', () => {
  assert.equal(byKey.co_puc_active_household_goods_permit_listings.destination, '/colorado/permits');
  assert.equal(byKey.co_puc_active_household_goods_permit_listings.value, 203);
  assert.equal(byKey.co_puc_revoked_household_goods_permit_listings.destination, '/colorado/permits?status=revoked');
  assert.equal(byKey.co_puc_suspended_household_goods_permit_listings.destination, '/colorado/permits?status=suspended');
  assert.equal(byKey.va_dmv_household_goods_carrier_listings.destination, '/virginia/household-goods');
  assert.equal(byKey.va_dmv_household_goods_carrier_listings.value, 192);
  assert.equal(byKey.va_dmv_property_carrier_listings.destination, '/virginia/property-carriers');
  assert.equal(byKey.va_dmv_property_carrier_listings.value, 4916);
  assert.equal(byKey.pa_puc_hhg_operator_list_rows.destination, '/pennsylvania/operators');
  assert.equal(byKey.pa_puc_hhg_operator_list_rows.value, 269);
  assert.equal(byKey.ny_dot_2026_hhg_bulletin_observations.destination, '/new-york/bulletin');
  assert.equal(byKey.ny_dot_2026_hhg_bulletin_observations.value, 27);
  assert.equal(HOMEPAGE_UNACQUIRED_ROSTER_KEYS.has('ny_current_hhg_roster'), true);
  assert.equal(HOMEPAGE_UNACQUIRED_ROSTER_KEYS.has('ny_dot_2026_hhg_bulletin_observations'), false);
  assert.equal(byKey.ny_current_hhg_roster, undefined);
  assert.equal(byKey.florida_fdacs_im_registrations.destination, '/florida/registrations');
  assert.equal(byKey.florida_fdacs_im_active_registrations.destination, '/florida/registrations?status=active');
  assert.equal(byKey.florida_fdacs_mb_active_registrations.destination, '/florida/moving-brokers');
  assert.equal(byKey.florida_fdacs_verified_identity_links.destination, '/florida/verified-links');
  assert.equal(byKey.florida_hq_publishable_profiles.destination, '/companies?hqState=FL');
});

test('Colorado, Virginia, and Pennsylvania lists keep the acquired grain and counts', () => {
  const active = coloradoPermitListing('active');
  const revoked = coloradoPermitListing('revoked');
  const suspended = coloradoPermitListing('suspended');
  const virginia = virginiaHouseholdGoodsListings();
  const property = virginiaPropertyCarrierListings();
  const pennsylvania = pennsylvaniaOperatorListings();

  assert.equal(active.listingCount, 203);
  assert.equal(active.rows.length, 203);
  assert.equal(revoked.listingCount, 207);
  assert.equal(revoked.rows.length, 205);
  assert.equal(suspended.listingCount, 5);
  assert.equal(suspended.rows.length, 5);
  assert.equal(virginia.listingCount, 192);
  assert.equal(virginia.rows.length, 192);
  assert.equal(property.listingCount, 4916);
  assert.equal(property.rows.length, 4916);
  assert.equal(pennsylvania.listingCount, 269);
  assert.equal(pennsylvania.rows.length, 267);

  for (const model of [active, revoked, suspended, virginia, property, pennsylvania]) {
    assert.ok(model.notes.includes(STATE_LISTING_GRAIN));
    assert.equal(model.rows.every((row) => row.profileHref === null), true);
    assert.match(model.notes.join(' '), /state listings/);
    assert.doesNotMatch(JSON.stringify(model), /best mover|get a quote|hire a|trusted mover|recommended mover/i);
  }

  assert.equal(active.rows.every((row) => row.status === 'ACTIVE' && /^HHG-\d{5}$/.test(row.identifier)), true);
  assert.equal(virginia.identifierHeading, 'Certificate number');
  assert.equal(property.identifierHeading, 'Permit number');
  assert.equal(property.rows.filter((row) => row.identifier === 'Blank on the listing').length, 1);
  assert.equal(pennsylvania.rows.some((row) => row.name.includes('&amp;')), false);
  assert.equal(pennsylvania.rows.some((row) => row.name.includes('&')), true);
});

test('New York bulletin list keeps the re-collected observations and explains the prior 108', () => {
  const model = newYorkBulletinListings();
  const cases = new Set(model.rows.map((row) => row.identifier));

  assert.equal(model.path, '/new-york/bulletin');
  assert.equal(model.header, NY_BULLETIN_OBSERVATION_HEADER);
  assert.match(model.header, /bulletin application observations/);
  assert.match(model.header, /not a current authorized mover/);
  assert.match(model.header, /not a unique company/);
  assert.match(model.header, /not an FMCSA profile/);
  assert.match(model.header, /not a ranking/);
  assert.equal(model.listingCount, 27);
  assert.equal(model.rows.length, 27);
  assert.equal(cases.size, 25);
  assert.equal(model.rows.filter((row) => row.identifier === '43527').length, 2);
  assert.equal(model.rows.filter((row) => row.identifier === '43561').length, 2);
  assert.equal(model.rows[0].bulletinDate, '2026-01-14');
  assert.equal(model.rows[0].identifier, '43403');
  assert.equal(model.rows[0].name, 'Baya Con Baya Inc.');
  assert.equal(model.rows[0].status, 'New Service');
  assert.equal(model.rows.every((row) => row.profileHref === null && row.bulletinDate && row.name && row.identifier), true);
  assert.match(model.notes.join(' '), /homepage card shows 27/);
  assert.match(model.notes.join(' '), /prior count of 108/);
  assert.match(model.notes.join(' '), /Property, except household goods/);
  assert.match(model.notes.join(' '), /SHA-256/);
  assert.doesNotMatch(JSON.stringify(model), /best mover|get a quote|hire a|trusted mover|recommended mover/i);
});
