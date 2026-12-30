import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { resolveCompanyTypeBadges, resolveCompanyTypeBadgesFromCompany } from '@/lib/companies/type-badges';
import { prepareCompaniesForDirectoryClient } from '@/lib/directory/directory-client-payload';
import { enrichDirectoryWithStaticCountyCoverage } from '@/lib/directory/enrich-static-county-coverage';
import { localMoverToCompany } from '@/lib/directory/local-mover-to-company';
import { normalizeCompanyForDisplay } from '@/lib/directory/normalize-company';
import { hasConfirmedInterstateAuthority } from '@/lib/fmcsa/interstate-authority';
import { collectShortlist, hasInterstateAuthority, servesPickupShortlist } from '@/lib/home/rank-movers-for-route';
import { householdGoodsAuthorityOnFile } from '@/lib/home/resolve-route-from-zip';
import { countyCardTypeScope } from '@/lib/local-movers/county-card-authority';
import { companyToLocalMover } from '@/lib/local-movers/company-to-local-mover';
import type { LocalMover } from '@/lib/local-movers/types';
import { toMoveTrustProfile } from '@/lib/network/adapters/to-move-trust-profile';
import { regulatoryCopyForProvider } from '@/lib/provider/copy';
import { resolveProviderEligibility } from '@/lib/provider/eligibility';
import { mapCompanyRow } from '@/lib/supabase/queries/companies';
import { getCompanyVerificationStatus } from '@/lib/trust/verification-status';
import type { Company } from '@/types';

/** A name, a USDOT and an MC. No FMCSA check behind any of it. */
const numbersOnly: LocalMover = {
  id: 'numbers-only-movers',
  name: 'Numbers Only Movers',
  profileSlug: 'numbers-only-movers',
  shortDescription: '',
  services: ['Long Distance'],
  usdotNumber: '3999991',
  mcNumber: '999991',
  city: 'Miami, FL',
};

const company = (extra: Partial<Company> = {}): Company =>
  ({ ...localMoverToCompany(numbersOnly), ...extra }) as Company;

const miami = {
  zip: '33101', lat: 25.7791, lng: -80.1978, city: 'Miami',
  stateCode: 'FL', stateName: 'Florida', stateSlug: 'florida',
};

const row = (extra: Record<string, unknown> = {}) => ({
  id: 'row-1', slug: 'row-movers', name: 'Row Movers', headquarters: 'Miami, FL',
  usdot_number: '3999991', mc_number: '999991', fmcsa_complaints: 0, fmcsa_shipments: 1000,
  ...extra,
});

test('a USDOT, an MC, an active registration, a scope or an entity type is not authority', () => {
  for (const facts of [
    {},
    { usdotStatus: 'ACTIVE' as const },
    { serviceScope: 'interstate' as const },
    { entityType: 'Carrier' },
    { usdotStatus: 'ACTIVE' as const, serviceScope: 'interstate' as const, entityType: 'Carrier' },
  ]) {
    const c = company(facts);
    const label = JSON.stringify(facts);
    assert.equal(hasConfirmedInterstateAuthority(c), false, label);
    assert.equal(hasInterstateAuthority(c), false, label);
    assert.equal(servesPickupShortlist(c, miami, true), false, label);
    const status = getCompanyVerificationStatus(c);
    assert.equal(status.directoryVerified, false, label);
    assert.equal(status.fmcsa, null, label);
    for (const badge of resolveCompanyTypeBadgesFromCompany(c)) {
      assert.doesNotMatch(badge.label, /interstate/i, label);
      assert.doesNotMatch(badge.description, /holds both|authorized to operate/i, label);
    }
  }
});

test('active authority on file is confirmed; contrary evidence always wins', () => {
  assert.equal(hasConfirmedInterstateAuthority(company({ authorityActive: true })), true);
  assert.equal(hasConfirmedInterstateAuthority(company({ saferHhgAuditCategory: 'authorized_hhg_mover' })), true);
  // American Van Lines, reviewed SAFER snapshot: the listing must be that business (001E).
  assert.equal(hasConfirmedInterstateAuthority({ usdotNumber: '614506', name: 'American Van Lines' }), true);
  assert.equal(hasConfirmedInterstateAuthority({ usdotNumber: '614506' }), false);
  assert.equal(hasConfirmedInterstateAuthority({ usdotNumber: '614506', name: 'Some Agent Moving' }), false);
  for (const against of [
    { outOfService: true },
    { usdotStatus: 'INACTIVE' as const },
    { usdotStatus: 'OUT OF SERVICE' as const },
    { serviceScope: 'intrastate' as const },
  ]) {
    assert.equal(hasConfirmedInterstateAuthority(company({ authorityActive: true, ...against })), false);
  }
  assert.equal(
    hasConfirmedInterstateAuthority(company({ authorityActive: false, saferHhgAuditCategory: 'authorized_hhg_mover' })),
    false
  );
});

test('type badges: numbers earn none, a listed carrier says Carrier, confirmed says Interstate Carrier', () => {
  assert.deepEqual(resolveCompanyTypeBadges({ usdotNumber: '3999991', mcNumber: '999991', services: ['Full Service'] }), []);
  assert.deepEqual(
    resolveCompanyTypeBadges({ usdotNumber: '3999991', entityType: 'Carrier' }).map((b) => b.label),
    ['Carrier']
  );
  assert.deepEqual(
    resolveCompanyTypeBadges({ usdotNumber: '3999991', entityType: 'Carrier', authorityActive: true }).map((b) => b.label),
    ['Interstate Carrier']
  );
  // The FMCSA record itself shows active common authority.
  assert.deepEqual(
    resolveCompanyTypeBadges({
      usdotNumber: '3999991',
      fmcsaRaw: { dotNumber: 3999991, commonAuthorityStatus: 'A', brokerAuthorityStatus: 'N' },
    }).map((b) => b.label),
    ['Interstate Carrier']
  );
});

test('eligibility and profile copy need active authority, not just the carrier role', () => {
  const listed = { serviceScope: 'interstate', entityType: 'Carrier', services: ['Carrier'], usdotNumber: '3999991' };
  assert.equal(resolveProviderEligibility(listed).interstateHhgCarrier, false);
  assert.doesNotMatch(regulatoryCopyForProvider(listed).detail, /Licensed by/);
  assert.match(regulatoryCopyForProvider(listed).detail, /not confirmed/);
  const active = { ...listed, authorityActive: true };
  assert.equal(resolveProviderEligibility(active).interstateHhgCarrier, true);
  assert.match(regulatoryCopyForProvider(active).detail, /Licensed by/);
});

test('interstate shortlist: household-goods cargo without authority stays on file, not confirmed', () => {
  const cargo = company({ id: 'cargo', slug: 'cargo', householdGoodsCargoListed: true, entityType: 'Carrier' });
  const bare = company({ id: 'bare', slug: 'bare' });
  const active = company({ id: 'active', slug: 'active', householdGoodsCargoListed: true, authorityActive: true });
  const interstate = collectShortlist([cargo, bare, active], miami, null, { interstate: true });
  assert.deepEqual(interstate.confirmed.map((c) => c.slug), ['active']);
  assert.deepEqual(interstate.hidden.map((c) => c.slug).sort(), ['bare', 'cargo']);
  assert.equal(interstate.hidden.find((c) => c.slug === 'bare')?.householdGoodsEvidence, null);
  // Same-state moves do not need interstate authority.
  const sameState = collectShortlist([cargo, bare], miami, null, { interstate: false });
  assert.deepEqual(sameState.confirmed.map((c) => c.slug), ['cargo']);
  // The "has household-goods authority" filter fact needs authority as well as cargo.
  assert.equal(householdGoodsAuthorityOnFile(sameState.confirmed[0]!), false);
  assert.equal(householdGoodsAuthorityOnFile(interstate.confirmed[0]!), true);
});

test('county catalog movers added to the directory carry no FMCSA claim', () => {
  const added = enrichDirectoryWithStaticCountyCoverage([]);
  assert.ok(added.length > 0);
  for (const c of added) {
    assert.equal(c.authorityActive, null, c.slug);
    assert.equal(c.outOfService, null, c.slug);
    assert.equal(c.usdotStatus, null, c.slug);
    assert.equal(c.isVerified, false, c.slug);
    assert.equal(c.fmcsaShipments, null, c.slug);
    assert.notEqual(c.serviceScope, 'interstate', c.slug);
  }
});

test('county cards: a USDOT number does not set an interstate scope', () => {
  assert.equal(countyCardTypeScope(numbersOnly).serviceScope, undefined);
  assert.equal(countyCardTypeScope({ ...numbersOnly, authorityActive: true }).serviceScope, 'interstate');
  assert.equal(countyCardTypeScope({ ...numbersOnly, authorityActive: true, outOfService: true }).serviceScope, undefined);
  const base = { slug: 'x', name: 'X Movers', usdot_number: '3999991' };
  assert.equal(companyToLocalMover(base).outOfService, undefined);
  assert.equal(companyToLocalMover({ ...base, out_of_service: false }).outOfService, undefined);
  assert.equal(
    companyToLocalMover({ ...base, out_of_service: false, fmcsa_raw: { dotNumber: 3999991 } }).outOfService,
    false
  );
  assert.equal(companyToLocalMover({ ...base, out_of_service: true }).outOfService, true);
});

test('out-of-service status is yes, no, or unknown, through every directory step', () => {
  assert.equal(mapCompanyRow(row()).outOfService, null);
  assert.equal(mapCompanyRow(row({ out_of_service: false })).outOfService, null, 'a column default is not a check');
  assert.equal(
    mapCompanyRow(row({ out_of_service: false, fmcsa_last_checked: '2026-12-01T00:00:00Z' })).outOfService,
    false
  );
  assert.equal(mapCompanyRow(row({ out_of_service: true })).outOfService, true);
  for (const value of [true, false, null]) {
    const [sent] = prepareCompaniesForDirectoryClient([normalizeCompanyForDisplay(company({ outOfService: value }))]);
    assert.equal(sent!.outOfService, value);
  }
});

test('a stored authority flag never establishes authority alone (001E)', () => {
  // As state-register imports write it: true, never checked, no FMCSA record.
  assert.equal(mapCompanyRow(row({ authority_active: true })).authorityActive, null);
  // A check date is not a record (a failed lookup writes one too).
  assert.equal(mapCompanyRow(row({ authority_active: true, fmcsa_last_checked: '2026-12-01T00:00:00Z' })).authorityActive, null);
  assert.equal(mapCompanyRow(row({ authority_active: false })).authorityActive, false);
  const active = { dotNumber: 3999991, statusCode: 'A', allowedToOperate: 'Y', commonAuthorityStatus: 'A' };
  assert.equal(mapCompanyRow(row({ authority_active: true, fmcsa_raw: active })).authorityActive, true);
  const local = { slug: 'x', name: 'X Movers', usdot_number: '3999991', authority_active: true };
  assert.equal(companyToLocalMover(local).authorityActive, null);
  // A record with this USDOT but no authority code does not confirm the stored flag.
  assert.equal(companyToLocalMover({ ...local, fmcsa_raw: { dotNumber: 3999991 } }).authorityActive, null);
  assert.equal(companyToLocalMover({ ...local, fmcsa_raw: active }).authorityActive, true);
});

test('shipments and complaints stay unknown when no source reports them', () => {
  const mapped = mapCompanyRow(row());
  assert.equal(mapped.fmcsaShipments, null, 'the stored estimate is not published');
  assert.equal(mapped.fmcsaComplaintsRecorded, false);
  assert.equal(mapped.complaintsLast12m, undefined, 'a default 0 is not a count');
  for (const value of [0, null, undefined, Number.NaN]) {
    assert.equal(normalizeCompanyForDisplay(company({ fmcsaShipments: value as number })).fmcsaShipments, null);
  }
  const [sent] = prepareCompaniesForDirectoryClient([mapped]);
  assert.equal(sent!.fmcsaShipments, null);
});

test('no page divides complaints by shipments or offers a ratio sort', () => {
  for (const file of [
    'components/directory/directory-client.tsx',
    'components/directory/auto-transport-directory-client.tsx',
    'components/compare/compare-client.tsx',
    'lib/directory/filter-companies.ts',
    'lib/directory/query-db-directory-page.ts',
    'lib/data.ts',
    'lib/utils.ts',
    'lib/data-quality/metrics.ts',
  ]) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /fmcsaShipments|Complaint Ratio|COMPLAINT RATIO|\/ ?1k/, file);
  }
});

test('the network profile does not present a USDOT registration as authority', () => {
  const registered = toMoveTrustProfile(company({ usdotStatus: 'ACTIVE' }));
  assert.equal(registered.verification.isVerified, false);
  assert.equal(registered.verification.primaryLabel, 'Verify USDOT on FMCSA SAFER');
  assert.equal(registered.extensions?.move?.authorityStatus, undefined);
  const active = toMoveTrustProfile(company({ authorityActive: true }));
  assert.equal(active.extensions?.move?.authorityStatus, 'ACTIVE');
});
