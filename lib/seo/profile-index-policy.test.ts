import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Company } from '@/types';
import { loadWave1Manifest } from '@/lib/state-hhg/fl/wave-1';
import { profileSeoTitle } from '@/lib/company/research-profile';
import {
  INDEX_HHG_BROKERS,
  INDEX_OUT_OF_SERVICE,
  canonicalProfileSlug,
  profileHouseholdGoodsEvidence,
  profileIndexDecision,
  profileSitemapCompanies,
} from '@/lib/seo/profile-index-policy';

function company(partial: Partial<Company> & Pick<Company, 'slug' | 'name'>): Company {
  return {
    id: partial.id ?? partial.slug,
    usdotNumber: '',
    mcNumber: '',
    fmcsaSafetyRating: 'Not Rated',
    fmcsaComplaints: 0,
    fmcsaShipments: 0,
    bbbRating: 'NR',
    bbbAccredited: false,
    overallRating: 0,
    reviewCount: 0,
    reputationScore: 0,
    yearsInBusiness: 0,
    avgPricePerMove: 0,
    priceRange: '',
    coverage: 'Regional',
    services: [],
    specialties: [],
    ratingBreakdown: { fiveStar: 0, fourStar: 0, threeStar: 0, twoStar: 0, oneStar: 0 },
    isVerified: false,
    lastUpdated: '2026-12-20',
    headquarters: 'Austin, TX',
    website: '',
    description: '',
    shortDescription: '',
    foundedYear: 0,
    publicationState: null,
    indexable: null,
    authorityActive: true,
    outOfService: false,
    usdotStatus: 'ACTIVE',
    fmcsaLastChecked: '2026-12-20T00:00:00.000Z',
    ...partial,
  } as Company;
}

const hhgCarrier = company({
  slug: 'alltrust-moving-storage',
  name: 'Alltrust Moving & Storage',
  usdotNumber: '2206191',
  entityType: 'Carrier',
  services: ['Carrier'],
  householdGoodsCargoListed: true,
});

test('founder defaults index household-goods brokers and skip out-of-service records', () => {
  assert.equal(INDEX_HHG_BROKERS, true);
  assert.equal(INDEX_OUT_OF_SERVICE, false);
});

test('group A indexes a confirmed household-goods carrier', () => {
  const decision = profileIndexDecision(hhgCarrier);
  assert.equal(decision.group, 'A');
  assert.equal(decision.index, true);
  assert.match(decision.reason, /^shortlist:/);
});

test('group A includes the active-authority carrier the shortlist confirms without a cargo list', () => {
  const decision = profileIndexDecision(
    company({
      slug: 'plain-movers',
      name: 'Plain Movers',
      usdotNumber: '1000001',
      entityType: 'Carrier',
      services: ['Carrier'],
      serviceScope: 'interstate',
      householdGoodsCargoListed: null,
    }),
  );
  assert.equal(decision.group, 'A');
  assert.equal(decision.index, true);
  assert.match(decision.reason, /active_operating_authority|active_authority_carrier/);
});

test('group A keeps a same-state in-state mover the shortlist lists', () => {
  const decision = profileIndexDecision(
    company({
      slug: 'local-movers-co',
      name: 'Local Movers Co',
      usdotNumber: '1000002',
      entityType: 'Carrier',
      services: ['Carrier', 'Local Mover'],
      serviceScope: 'intrastate',
      householdGoodsCargoListed: null,
    }),
  );
  assert.equal(decision.group, 'A');
  assert.equal(decision.index, true);
  assert.match(decision.reason, /state_listed_local/);
});

test('group B indexes an active household-goods broker', () => {
  const decision = profileIndexDecision(
    company({
      slug: 'hhg-broker-co',
      name: 'HHG Broker Co',
      usdotNumber: '1000003',
      entityType: 'Broker',
      services: ['Broker'],
      saferHhgAuditCategory: 'broker_hhg_only',
      householdGoodsCargoListed: null,
    }),
  );
  assert.equal(decision.group, 'B');
  assert.equal(decision.index, true);
  assert.equal(decision.reason, 'hhg_broker');
});

test('group B indexes a carrier/broker with active broker authority and an HHG broker audit', () => {
  const decision = profileIndexDecision(
    company({
      slug: 'dual-hhg-broker',
      name: 'Dual HHG Broker',
      usdotNumber: '1000004',
      entityType: 'Carrier/Broker',
      services: ['Carrier / Broker'],
      saferHhgAuditCategory: 'broker_hhg_only',
      householdGoodsCargoListed: null,
      fmcsaRaw: { commonAuthorityStatus: 'A', brokerAuthorityStatus: 'A' },
    }),
  );
  assert.equal(decision.group, 'B');
  assert.equal(decision.index, true);
});

test('a household-goods carrier who also brokers stays in group A', () => {
  const decision = profileIndexDecision(
    company({
      slug: 'carrier-and-broker',
      name: 'Carrier And Broker Movers',
      usdotNumber: '1000005',
      entityType: 'Carrier/Broker',
      services: ['Carrier / Broker'],
      householdGoodsCargoListed: true,
      fmcsaRaw: { brokerAuthorityStatus: 'A' },
    }),
  );
  assert.equal(decision.group, 'A');
  assert.equal(decision.index, true);
});

test('group C noindexes general freight and missing USDOT records; an active broker with no audit is B', () => {
  const freight = profileIndexDecision(
    company({
      slug: 'freight-only',
      name: 'Freight Only Movers',
      usdotNumber: '1000006',
      entityType: 'Carrier',
      services: ['Carrier'],
      saferHhgAuditCategory: 'general_freight_only',
      householdGoodsCargoListed: false,
    }),
  );
  assert.equal(freight.group, 'C');
  assert.equal(freight.index, false);
  assert.equal(freight.reason, 'safer_audit:general_freight_only');

  const propertyBroker = profileIndexDecision(
    company({
      slug: 'property-broker',
      name: 'Property Broker LLC',
      usdotNumber: '1000007',
      entityType: 'Broker',
      services: ['Broker'],
      householdGoodsCargoListed: false,
      serviceScope: 'intrastate',
    }),
  );
  assert.equal(propertyBroker.group, 'B');
  assert.equal(propertyBroker.index, true);
  assert.equal(propertyBroker.reason, 'active_broker');

  const inactiveBroker = profileIndexDecision(
    company({
      slug: 'inactive-broker',
      name: 'Inactive Broker LLC',
      usdotNumber: '1000011',
      entityType: 'Broker',
      services: ['Broker'],
      authorityActive: false,
    }),
  );
  assert.equal(inactiveBroker.group, 'C');
  assert.equal(inactiveBroker.index, false);

  const noDot = profileIndexDecision(
    company({
      slug: 'no-dot-movers',
      name: 'No Dot Movers',
      entityType: 'Carrier',
      services: ['Carrier'],
      usdotNumber: '',
      fmcsaLastChecked: null,
    }),
  );
  assert.equal(noDot.group, 'C');
  assert.equal(noDot.index, false);
});

test('floor: a known role and a dated FMCSA check are required for A and B', () => {
  const noDate = profileIndexDecision(
    company({
      ...hhgCarrier,
      slug: 'hhg-no-date',
      fmcsaLastChecked: '   ',
      saferHhgAuditLookedUpAt: null,
    }),
  );
  assert.equal(noDate.group, 'C');
  assert.equal(noDate.index, false);
  assert.equal(noDate.reason, 'missing_fmcsa_check');

  const auditDateOnly = profileIndexDecision(
    company({
      ...hhgCarrier,
      slug: 'hhg-audit-date',
      fmcsaLastChecked: null,
      saferHhgAuditLookedUpAt: '2026-12-23T00:00:00.000Z',
    }),
  );
  assert.equal(auditDateOnly.group, 'A');
  assert.equal(auditDateOnly.index, true);

  const unknownRole = profileIndexDecision(
    company({
      slug: 'unknown-role-movers',
      name: 'Unknown Role Movers',
      usdotNumber: '',
      entityType: '',
      services: [],
      householdGoodsCargoListed: true,
      fmcsaLastChecked: '2026-12-20T00:00:00.000Z',
    }),
  );
  assert.equal(unknownRole.group, 'C');
  assert.equal(unknownRole.reason, 'unknown_role');
});

test('a shortlist carrier without a dated check stays in C', () => {
  const decision = profileIndexDecision(
    company({
      ...hhgCarrier,
      slug: 'shortlist-without-date',
      fmcsaLastChecked: null,
      saferHhgAuditLookedUpAt: null,
    }),
  );
  assert.equal(decision.group, 'C');
  assert.equal(decision.reason, 'missing_fmcsa_check');
});

test('group C keeps hold profiles, Florida state-wave profiles, blocked publication, unverified audits, and out-of-service records', () => {
  const hold = profileIndexDecision(company({ ...hhgCarrier, slug: 'cord-moving-storage' }));
  assert.equal(hold.group, 'C');
  assert.equal(hold.reason, 'hold_profile');

  const member = loadWave1Manifest().members[0];
  assert.ok(member);
  const wave = profileIndexDecision(
    company({
      ...hhgCarrier,
      id: member!.companyId,
      slug: member!.slug,
      publicationState: 'PUBLISHABLE',
    }),
  );
  assert.equal(wave.group, 'C');
  assert.equal(wave.reason, 'florida_state_wave');

  const blocked = profileIndexDecision(
    company({ ...hhgCarrier, slug: 'ingested-carrier', publicationState: 'INGESTED' }),
  );
  assert.equal(blocked.group, 'C');
  assert.equal(blocked.reason, 'publication_blocked');

  const hidden = profileIndexDecision(
    company({ ...hhgCarrier, slug: 'hidden-carrier', indexable: false }),
  );
  assert.equal(hidden.group, 'C');
  assert.equal(hidden.reason, 'indexable_false');

  const otherDot = profileIndexDecision(
    company({
      ...hhgCarrier,
      slug: 'other-dot',
      saferHhgAuditCategory: 'unverified',
    }),
  );
  assert.equal(otherDot.group, 'C');
  assert.equal(otherDot.reason, 'safer_audit_other_usdot');

  const out = profileIndexDecision(
    company({ ...hhgCarrier, slug: 'out-of-service', outOfService: true }),
  );
  assert.equal(out.group, 'C');
  assert.equal(out.reason, 'out_of_service_or_inactive');
});

test('index flags can include out-of-service carriers and exclude brokers', () => {
  const out = profileIndexDecision(
    company({ ...hhgCarrier, slug: 'out-included', outOfService: true }),
    { indexOutOfService: true },
  );
  assert.equal(out.group, 'A');
  assert.equal(out.index, true);

  const broker = profileIndexDecision(
    company({
      slug: 'broker-off',
      name: 'Broker Off',
      usdotNumber: '1000008',
      entityType: 'Broker',
      services: ['Broker'],
      saferHhgAuditCategory: 'broker_hhg_only',
      householdGoodsCargoListed: null,
    }),
    { indexHhgBrokers: false },
  );
  assert.equal(broker.group, 'C');
  assert.equal(broker.index, false);
  assert.equal(broker.reason, 'brokers_disabled');
});

test('profile page says How we check and labels the FMCSA date', () => {
  const page = readFileSync('app/(move)/companies/[slug]/page.tsx', 'utf8');
  assert.match(page, /label="How we check"/);
  assert.match(page, /const evidence = profileHouseholdGoodsEvidence\(roleCompany\)/);
  assert.match(page, /profileSeoTitle\(roleCompany, evidence, indexDecision\.group\)/);
  assert.match(page, /profileSeoDescription\(roleCompany, evidence\)/);
  assert.match(page, /FMCSA record checked/);
  assert.equal(page.includes('FmcsaLastVerified'), false);
  assert.equal(page.includes('Regulatory data refreshed'), false);
  assert.equal(page.includes('how we vet'), false);
});

test('SAFER backfill categories pick the group and an honest title', () => {
  function audited(category: string | null, extra: Partial<Company> = {}) {
    return company({
      slug: `audit-${category ?? 'none'}`,
      name: 'Audit Fixture Movers',
      usdotNumber: '3000001',
      entityType: 'Carrier',
      services: ['Carrier'],
      authorityActive: true,
      householdGoodsCargoListed: null,
      saferHhgAuditCategory: category,
      ...extra,
    });
  }

  const mover = audited('authorized_hhg_mover');
  const moverDecision = profileIndexDecision(mover);
  assert.equal(moverDecision.group, 'A');
  assert.match(
    profileSeoTitle(mover, profileHouseholdGoodsEvidence(mover), moverDecision.group),
    /Audit Fixture Movers: Licensed Interstate Mover · USDOT 3000001/,
  );

  const broker = audited('broker_hhg_only', { entityType: 'Broker', services: ['Broker'] });
  const brokerDecision = profileIndexDecision(broker);
  assert.equal(brokerDecision.group, 'B');
  assert.match(
    profileSeoTitle(broker, profileHouseholdGoodsEvidence(broker), brokerDecision.group),
    /Audit Fixture Movers: Broker, Not a Mover · USDOT 3000001/,
  );

  for (const category of [
    'general_freight_only',
    'hhg_freight_forwarder',
    'not_authorized_or_oos',
    'unknown_inactive_record',
    'unverified',
  ]) {
    const row = audited(category);
    const decision = profileIndexDecision(row);
    assert.equal(decision.group, 'C', category);
    assert.equal(decision.index, false, category);
    const title = profileSeoTitle(row, profileHouseholdGoodsEvidence(row), decision.group);
    assert.match(title, /Audit Fixture Movers · USDOT 3000001: FMCSA Record/, category);
    assert.doesNotMatch(title, /Licensed|\bMover\b|household-goods/i, category);
  }

  const fallback = audited(null);
  const fallbackDecision = profileIndexDecision(fallback);
  assert.equal(fallbackDecision.group, 'A');
  const fallbackTitle = profileSeoTitle(
    fallback,
    profileHouseholdGoodsEvidence(fallback),
    fallbackDecision.group,
  );
  assert.match(fallbackTitle, /Audit Fixture Movers · USDOT 3000001: License & FMCSA Record/);
  assert.doesNotMatch(fallbackTitle, /Licensed|\bMover\b|household-goods/i);
});

test('a stored carrier that FMCSA lists as a broker is group B, not A', () => {
  const row = company({
    slug: 'stored-carrier-fmcsa-broker',
    name: 'Pilo Services LLC',
    usdotNumber: '3000002',
    entityType: 'Carrier',
    services: ['Carrier'],
    authorityActive: true,
    householdGoodsCargoListed: null,
    fmcsaRaw: { entityType: 'BROKER', brokerAuthorityStatus: 'A' },
  });
  const decision = profileIndexDecision(row);
  assert.equal(decision.group, 'B');
  assert.equal(decision.index, true);
  assert.match(
    profileSeoTitle(row, profileHouseholdGoodsEvidence(row), decision.group),
    /Pilo Services LLC: Broker, Not a Mover · USDOT 3000002/,
  );
});

test('sitemap companies are groups A and B, canonical, and deduped', () => {
  const alias = company({
    ...hhgCarrier,
    slug: 'north-american-moving-storage',
    name: 'North American Moving & Storage',
    usdotNumber: '70851',
    lastUpdated: '2026-12-01',
  });
  const brand = company({
    ...hhgCarrier,
    slug: 'north-american-van-lines',
    name: 'North American Van Lines',
    usdotNumber: '70851',
    lastUpdated: '2026-12-19',
  });
  const broker = company({
    slug: 'listed-broker',
    name: 'Listed Broker',
    usdotNumber: '1000009',
    entityType: 'Broker',
    services: ['Broker'],
    saferHhgAuditCategory: 'broker_hhg_only',
    householdGoodsCargoListed: null,
  });
  const freight = company({
    slug: 'skip-freight',
    name: 'Skip Freight Movers',
    usdotNumber: '1000010',
    entityType: 'Carrier',
    services: ['Carrier'],
    saferHhgAuditCategory: 'general_freight_only',
    householdGoodsCargoListed: false,
  });
  const listed = profileSitemapCompanies([alias, brand, broker, freight, company({ ...hhgCarrier, slug: 'cord-moving-storage' })]);
  const slugs = listed.map((row) => row.slug).sort();
  assert.deepEqual(slugs, ['listed-broker', 'north-american-van-lines']);
  assert.equal(canonicalProfileSlug(alias), 'north-american-van-lines');
  assert.equal(listed.find((row) => row.slug === 'north-american-van-lines')?.lastUpdated, '2026-12-19');
});
