import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  authorityLabel,
  namesDiffer,
  profileSeoDescription,
  profileSeoTitle,
  researchRole,
  roleExplanation,
} from '@/lib/company/research-profile';

test('display name differs from legal name', () => {
  assert.equal(
    namesDiffer({ name: 'TWO MEN AND A TRUCK', fmcsaLegalName: 'Example Moving LLC' }),
    true,
  );
  assert.equal(namesDiffer({ name: 'SHIFL INC', fmcsaLegalName: 'SHIFL INC' }), false);
});

test('roles are factual and unknown is not broker', () => {
  assert.equal(researchRole({ entityType: 'Carrier', services: ['Carrier'] }), 'Carrier');
  assert.equal(researchRole({ entityType: 'Broker', services: ['Broker'] }), 'Broker');
  assert.equal(researchRole({ entityType: 'Carrier/Broker', services: [] }), 'Carrier / Broker');
  assert.equal(researchRole({ entityType: '', services: [] }), 'Unknown');
  assert.match(roleExplanation('Unknown'), /not the same as broker/i);
  assert.doesNotMatch(roleExplanation('Unknown'), /this is a broker|classified as a broker/i);
});

test('authority labels are regulatory not endorsement', () => {
  assert.equal(authorityLabel({ authorityActive: true }), 'Current authority recorded');
  assert.equal(authorityLabel({ authorityActive: false }), 'Authority not current in stored evidence');
  assert.equal(authorityLabel({ authorityActive: null }), 'Authority status unknown');
  assert.doesNotMatch(authorityLabel({ authorityActive: true }), /approved|trusted|safe|recommended/i);
});

test('SEO title follows household-goods evidence and keeps the full name', () => {
  const confirmed = profileSeoTitle(
    {
      name: 'SHIFL INC',
      usdotNumber: '3244649',
      entityType: 'Carrier',
      services: ['Carrier'],
    },
    'fmcsa_cargo',
    'A',
  );
  assert.match(confirmed, /^SHIFL INC: Licensed Interstate Mover · USDOT 3244649/);
  const unconfirmed = profileSeoTitle(
    {
      name: 'Freedom Delivery',
      usdotNumber: '2048484',
      entityType: 'Carrier',
      services: ['Carrier'],
    },
    'active_operating_authority',
    'A',
  );
  assert.match(unconfirmed, /^Freedom Delivery · USDOT 2048484: License & FMCSA Record/);
  assert.doesNotMatch(unconfirmed, /Licensed|\bMover\b|household-goods/i);
  const broker = profileSeoTitle(
    {
      name: 'Perpetuum Moving',
      usdotNumber: '3022145',
      entityType: 'Broker',
      services: ['Broker'],
    },
    null,
    'B',
  );
  assert.match(broker, /^Perpetuum Moving: Broker, Not a Mover · USDOT 3022145/);
  const withheld = profileSeoTitle(
    { name: 'SHIFL INC', usdotNumber: '3244649' },
    null,
    'C',
  );
  assert.match(withheld, /^SHIFL INC · USDOT 3244649: FMCSA Record/);
  assert.doesNotMatch(withheld, /Licensed|\bMover\b|household-goods/i);
  const fullName = 'North American Van Lines of the Greater Midwest';
  const longName = profileSeoTitle(
    {
      name: fullName,
      usdotNumber: '9990001',
      entityType: 'Carrier',
      services: ['Carrier'],
    },
    'fmcsa_cargo',
    'A',
  );
  assert.ok(longName.startsWith(fullName), longName);
  assert.equal(longName.includes('…'), false);
  assert.equal(longName.includes('...'), false);
  assert.doesNotMatch(longName, /best|top|trusted|recommended|safest|legit|reviews/i);
});

test('SEO description states role, authority, safety rating, the check date, and You decide', () => {
  const d = profileSeoDescription({
    name: 'SHIFL INC',
    usdotNumber: '3244649',
    mcNumber: '1019808',
    entityType: 'Carrier',
    services: ['Carrier'],
    householdGoodsCargoListed: true,
    authorityActive: true,
    fmcsaSafetyRating: 'Satisfactory',
    fmcsaLastChecked: '2026-12-20T00:00:00.000Z',
    slug: 'shifl-inc',
  }, 'fmcsa_cargo');
  assert.match(d, /FMCSA lists SHIFL INC as a household-goods carrier with active authority/);
  assert.match(d, /Safety rating: Satisfactory/);
  assert.match(d, /Record checked Dec 20, 2026/);
  assert.match(d, /You decide/);
  assert.doesNotMatch(d, /best|top|trusted|recommended|legit|\bverified\b|\bvet\b|1019808/i);
  assert.doesNotMatch(d, /review/i);
  const dual = profileSeoDescription({
    name: 'Dual Role Movers',
    usdotNumber: '9990002',
    entityType: 'Carrier/Broker',
    services: ['Carrier / Broker'],
    slug: 'dual-role-movers',
    fmcsaSafetyRating: 'Not Rated',
  });
  assert.match(dual, /mover and a broker/);
  assert.doesNotMatch(dual, /not a mover/i);
});
