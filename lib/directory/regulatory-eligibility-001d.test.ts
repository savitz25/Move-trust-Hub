/**
 * MOVE-SEO-RELIABILITY-001D: interstate eligibility and unknown evidence.
 *
 * - A USDOT or MC number, or a stored interstate scope, is not operating authority,
 *   a carrier or broker role, or household-goods evidence.
 * - Unmatched catalog listings (the 445-record bundled snapshot, county catalog
 *   injections) publish the listing only.
 * - A live record with unknown evidence keeps it unknown after a merge with the snapshot.
 * - Unknown shipments, out-of-service status and complaint counts stay unknown (null), and
 *   never produce a favorable complaint ratio or order.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { activeDirectoryMovers } from '@/data/active-directory-movers';
import { resolveCompanyTypeBadgesFromCompany } from '@/lib/companies/type-badges';
import { profileSeoDescription } from '@/lib/company/research-profile';
import {
  snapshotMoverToDirectoryCompany,
  withholdUnmatchedListing,
} from '@/lib/directory/active-directory-snapshot';
import { directoryFiltersFromSearchParams } from '@/lib/directory/build-directory-api-query';
import { prepareCompaniesForDirectoryClient } from '@/lib/directory/directory-client-payload';
import { enrichDirectoryWithStaticCountyCoverage } from '@/lib/directory/enrich-static-county-coverage';
import { filterCompanies } from '@/lib/directory/filter-companies';
import { localMoverToCompany } from '@/lib/directory/local-mover-to-company';
import { mergeDirectoryCompanies } from '@/lib/directory/merge-directory';
import { normalizeCompanyForDisplay } from '@/lib/directory/normalize-company';
import { companyMatchesServiceFilter } from '@/lib/directory/service-filter';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import {
  collectShortlist,
  hasInterstateAuthority,
  householdGoodsEvidence,
  rankMoversForPickup,
  servesStateOnFile,
} from '@/lib/home/rank-movers-for-route';
import type { Company } from '@/types';

const miami: UsZipPlace = {
  zip: '33101',
  lat: 25.7791,
  lng: -80.1978,
  city: 'Miami',
  stateCode: 'FL',
  stateName: 'Florida',
  stateSlug: 'florida',
};

function company(partial: Partial<Company> & Pick<Company, 'id' | 'slug' | 'name'>): Company {
  return normalizeCompanyForDisplay({
    shortDescription: '',
    description: '',
    foundedYear: 0,
    headquarters: 'Miami, FL',
    website: '',
    usdotNumber: '',
    mcNumber: '',
    fmcsaSafetyRating: 'Not Rated',
    fmcsaComplaints: 0,
    fmcsaShipments: 0,
    bbbRating: 'NR',
    bbbAccredited: false,
    overallRating: 0,
    reviewCount: null,
    reputationScore: 0,
    yearsInBusiness: 0,
    avgPricePerMove: 0,
    priceRange: '',
    coverage: '',
    services: [],
    specialties: [],
    ratingBreakdown: { fiveStar: 0, fourStar: 0, threeStar: 0, twoStar: 0, oneStar: 0 },
    isVerified: false,
    lastUpdated: '',
    ...partial,
  } as Company);
}

const snapshotRecords = Object.values(activeDirectoryMovers);
const published = snapshotRecords.map((mover) =>
  withholdUnmatchedListing(snapshotMoverToDirectoryCompany(mover))
);

describe('every bundled snapshot record, as published without a live match', () => {
  it('covers all 445 records', () => {
    assert.equal(snapshotRecords.length, 445);
    assert.equal(published.length, 445);
  });

  it('carries no identifier, role, scope, authority, coverage or volume claim', () => {
    for (const c of published) {
      assert.equal(c.catalogListingOnly, true, c.id);
      assert.equal(c.usdotNumber, '', `${c.id}: USDOT`);
      assert.equal(c.mcNumber, '', `${c.id}: MC`);
      assert.equal(c.authorityActive, null, `${c.id}: authority`);
      assert.equal(c.outOfService, null, `${c.id}: out of service`);
      assert.equal(c.usdotStatus, null, `${c.id}: USDOT status`);
      assert.equal(c.isVerified, false, `${c.id}: verified`);
      assert.equal(c.serviceScope, null, `${c.id}: scope`);
      assert.equal(c.entityType, null, `${c.id}: entity type`);
      assert.equal(c.coverage, '', `${c.id}: coverage`);
      assert.equal(c.coverageListed, false, `${c.id}: coverage listed`);
      assert.equal(c.fmcsaShipments, null, `${c.id}: shipments`);
      assert.equal(c.fmcsaComplaintsRecorded, false, `${c.id}: complaints`);
      for (const tag of c.services) {
        assert.doesNotMatch(String(tag), /carrier|broker/i, `${c.id}: role tag ${tag}`);
      }
      assert.ok(c.name && c.slug, `${c.id}: the listing stays`);
    }
  });

  it('gets no type badge, no carrier or broker filter match and no interstate authority', () => {
    for (const c of published) {
      assert.deepEqual(resolveCompanyTypeBadgesFromCompany(c), [], c.id);
      for (const role of ['Carrier', 'Broker', 'Carrier / Broker'] as const) {
        assert.equal(companyMatchesServiceFilter(c, role), false, `${c.id}: ${role}`);
      }
      assert.equal(hasInterstateAuthority(c), false, c.id);
      assert.equal(householdGoodsEvidence(c, { interstate: true }), null, `${c.id}: interstate`);
      assert.equal(householdGoodsEvidence(c, { interstate: false }), null, `${c.id}: same state`);
      // Coverage is not on file, so it does not "serve" any state beyond a written headquarters.
      assert.notEqual(servesStateOnFile(c, 'NV'), true, `${c.id}: coverage`);
    }
  });

  it('never reaches a confirmed interstate shortlist, and no row gets a default evidence label', () => {
    const pools = collectShortlist(published, miami, null, { interstate: true, limit: 1000 });
    assert.deepEqual(pools.confirmed, []);
    for (const row of pools.hidden) assert.equal(row.householdGoodsEvidence, null, row.id);
  });

  it('keeps a county assignment on a same-state route', () => {
    const first = published[0]!;
    const local = { ...first, headquarters: 'Miami, FL' };
    assert.equal(
      householdGoodsEvidence(local, { interstate: false, localSlugs: new Set([local.slug]) }),
      'county_assignment'
    );
    assert.equal(
      householdGoodsEvidence(local, { interstate: true, localSlugs: new Set([local.slug]) }),
      null
    );
  });

  it("the DTO sends the listing flag and no USDOT, MC or shipment estimate", () => {
    const dto = prepareCompaniesForDirectoryClient(published);
    assert.equal(dto.length > 0, true);
    for (const row of dto) {
      assert.equal(row.catalogListingOnly, true, row.id);
      assert.equal(row.usdotNumber, '', row.id);
      assert.equal(row.mcNumber, '', row.id);
      assert.equal(row.fmcsaShipments, null, row.id);
      assert.deepEqual(resolveCompanyTypeBadgesFromCompany(row), [], row.id);
    }
  });
});

describe('B2 failure cases', () => {
  it('a van line USDOT on another business does not lend it that authority', () => {
    // "A.C. White Transfer & Storage" carries Atlas Van Lines' USDOT 125550 in the snapshot.
    const mover = snapshotRecords.find((m) => m.name === 'A.C. White Transfer & Storage');
    assert.ok(mover, 'fixture record is in the snapshot');
    assert.equal(mover.usdotNumber?.replace(/\D/g, ''), '125550');
    const c = withholdUnmatchedListing(snapshotMoverToDirectoryCompany(mover));
    assert.equal(c.usdotNumber, '');
    assert.equal(hasInterstateAuthority(c), false);
    assert.equal(householdGoodsEvidence(c, { interstate: true }), null);
    assert.deepEqual(resolveCompanyTypeBadgesFromCompany(c), []);
  });

  it('a USDOT and MC with unknown authority is not authority, a role or HHG evidence', () => {
    const c = company({
      id: 'usdot-only',
      slug: 'usdot-only-moving',
      name: 'USDOT Only Moving',
      usdotNumber: '3100001',
      mcNumber: '900001',
      authorityActive: null,
    });
    assert.equal(hasInterstateAuthority(c), false);
    assert.equal(householdGoodsEvidence(c, { interstate: true }), null);
    assert.equal(householdGoodsEvidence(c, { interstate: false }), null);
    assert.deepEqual(resolveCompanyTypeBadgesFromCompany(c), []);
    assert.equal(companyMatchesServiceFilter(c, 'Carrier'), false);
  });

  it('a stored interstate scope with unknown authority is not authority', () => {
    const c = company({
      id: 'scope-only',
      slug: 'scope-only-moving',
      name: 'Scope Only Moving',
      usdotNumber: '3100002',
      serviceScope: 'interstate',
      entityType: 'Carrier',
      authorityActive: null,
      householdGoodsCargoListed: true,
    });
    assert.equal(hasInterstateAuthority(c), false);
    // Cargo evidence still counts on a same-state route; an interstate route needs authority.
    assert.equal(householdGoodsEvidence(c, { interstate: false }), 'fmcsa_cargo');
    assert.deepEqual(rankMoversForPickup([c], miami, null, { interstate: true }), []);
    assert.equal(rankMoversForPickup([c], miami, null, { interstate: false }).length, 1);
  });

  it('a live record with unknown evidence does not take the snapshot scope, USDOT or authority', () => {
    // Matched by slug (a live row with no USDOT). A short listed number keys by slug too.
    const mover = snapshotRecords.find((m) => m.profileSlug === 'zoom-movers')!;
    assert.ok(mover, 'fixture record is in the snapshot');
    const snapshot = {
      ...snapshotMoverToDirectoryCompany(mover),
      usdotNumber: '1234',
      mcNumber: '5678',
      // A snapshot side with every claim set, as older converters wrote it.
      serviceScope: 'interstate' as const,
      entityType: 'Carrier' as Company['entityType'],
      authorityActive: true,
      usdotStatus: 'ACTIVE' as const,
      outOfService: false,
      householdGoodsCargoListed: true,
      isVerified: true,
      fmcsaShipments: 1000,
    };
    const live = company({
      id: 'live-row',
      slug: snapshot.slug,
      name: mover.name,
      headquarters: 'Austin, TX',
      usdotNumber: '',
    });
    const [merged] = mergeDirectoryCompanies([live], [snapshot]);
    assert.ok(merged);
    assert.equal(merged.id, 'live-row');
    assert.equal(merged.usdotNumber, '', 'no USDOT from the snapshot');
    assert.equal(merged.mcNumber, '', 'no MC from the snapshot');
    assert.equal(merged.serviceScope, null);
    assert.equal(merged.entityType, null);
    assert.equal(merged.authorityActive, null);
    assert.equal(merged.usdotStatus, null);
    assert.equal(merged.outOfService, null);
    assert.equal(merged.householdGoodsCargoListed, null);
    assert.equal(merged.isVerified, false);
    assert.equal(merged.fmcsaShipments, null);
    assert.equal(hasInterstateAuthority(merged), false);
    assert.equal(householdGoodsEvidence(merged, { interstate: true }), null);
  });

  it('a live match by USDOT keeps the live evidence', () => {
    const mover = snapshotRecords.find((m) => (m.usdotNumber || '').replace(/\D/g, ''))!;
    const live = company({
      id: 'live-usdot',
      slug: 'live-usdot',
      name: mover.name,
      usdotNumber: mover.usdotNumber!,
      entityType: 'Carrier',
      serviceScope: 'interstate',
      authorityActive: true,
      outOfService: false,
      usdotStatus: 'ACTIVE',
      isVerified: true,
    });
    const [merged] = mergeDirectoryCompanies([live], [snapshotMoverToDirectoryCompany(mover)]);
    assert.ok(merged);
    assert.equal(merged.usdotNumber.replace(/\D/g, ''), mover.usdotNumber!.replace(/\D/g, ''));
    assert.equal(merged.authorityActive, true);
    assert.equal(merged.outOfService, false);
    assert.equal(merged.catalogListingOnly, undefined);
    assert.equal(hasInterstateAuthority(merged), true);
  });

  it('county catalog injections publish no ACTIVE, verified, interstate or identifier claim', () => {
    const injected = enrichDirectoryWithStaticCountyCoverage([]);
    assert.ok(injected.length > 0, 'county catalog movers are still listed');
    for (const c of injected) {
      assert.equal(c.catalogListingOnly, true, c.id);
      assert.notEqual(c.authorityActive, true, c.id);
      assert.notEqual(c.usdotStatus, 'ACTIVE', c.id);
      assert.equal(c.isVerified, false, c.id);
      assert.notEqual(c.serviceScope, 'interstate', c.id);
      assert.equal(c.usdotNumber, '', c.id);
      assert.ok((c.coverageCounties ?? []).length > 0, `${c.id}: county coverage kept`);
    }
  });

  it('a county catalog entry no longer gets 1,000 shipments, verified or national coverage', () => {
    const mover = snapshotRecords[0]!;
    const c = localMoverToCompany({ ...mover, usdotNumber: '2247505' });
    assert.equal(c.fmcsaShipments, null);
    assert.equal(c.isVerified, false);
    assert.equal(c.coverageListed, false, 'the default coverage value is not a coverage statement');
  });
});

describe('documented authority, role and route', () => {
  it('recorded active authority with a Carrier role and a USDOT is the interstate fallback', () => {
    const c = company({
      id: 'carrier',
      slug: 'documented-carrier',
      name: 'Documented Carrier Moving',
      usdotNumber: '3100003',
      entityType: 'Carrier',
      authorityActive: true,
      outOfService: false,
    });
    assert.equal(hasInterstateAuthority(c), true);
    assert.equal(householdGoodsEvidence(c, { interstate: true }), 'active_operating_authority');
    assert.equal(rankMoversForPickup([c], miami, null, { interstate: true }).length, 1);
    // Documented authority is not route service: no coverage is on file for Nevada.
    assert.equal(servesStateOnFile(c, 'NV'), null);
  });

  it('a broker-only record with active authority is not a mover on any shortlist', () => {
    const c = company({
      id: 'broker',
      slug: 'broker-only',
      name: 'Broker Only Moving',
      usdotNumber: '3100004',
      entityType: 'Broker',
      services: ['Broker'],
      authorityActive: true,
    });
    assert.equal(householdGoodsEvidence(c, { interstate: true }), null);
    const pools = collectShortlist([c], miami, null, { interstate: true });
    assert.deepEqual(pools.confirmed, []);
    assert.equal(pools.hidden.length, 1, 'still on file behind "Show all companies on file"');
    assert.equal(pools.hidden[0]?.householdGoodsEvidence, null);
  });

  it('out of service, inactive or recorded-inactive authority never counts', () => {
    const base = {
      id: 'x',
      slug: 'x',
      name: 'X Moving',
      usdotNumber: '3100005',
      entityType: 'Carrier' as Company['entityType'],
      householdGoodsCargoListed: true,
    };
    for (const extra of [
      { authorityActive: true, outOfService: true },
      { authorityActive: true, usdotStatus: 'INACTIVE' as const },
      { authorityActive: false },
    ]) {
      const c = company({ ...base, ...extra });
      assert.equal(hasInterstateAuthority(c), false, JSON.stringify(extra));
      assert.equal(householdGoodsEvidence(c, { interstate: true }), null, JSON.stringify(extra));
    }
  });

  it('federal: a SAFER HHG audit or a reviewed SAFER snapshot on the record’s own USDOT counts', () => {
    const audited = company({
      id: 'audited',
      slug: 'audited',
      name: 'Audited Moving',
      usdotNumber: '3100006',
      saferHhgAuditCategory: 'authorized_hhg_mover',
      authorityActive: null,
    });
    assert.equal(hasInterstateAuthority(audited), true);
    assert.equal(householdGoodsEvidence(audited, { interstate: true }), 'safer_hhg_audit');
    const atlas = company({
      id: 'atlas',
      slug: 'atlas-van-lines',
      name: 'Atlas Van Lines',
      headquarters: 'Evansville, IN',
      usdotNumber: '125550',
      authorityActive: null,
    });
    assert.equal(hasInterstateAuthority(atlas), true);
    assert.equal(householdGoodsEvidence(atlas, { interstate: true }), 'reviewed_safer');
  });

  it('state: an in-state listed mover stays on same-state routes and off interstate ones', () => {
    const local = company({
      id: 'local',
      slug: 'state-listed',
      name: 'State Listed Moving',
      serviceScope: 'intrastate',
    });
    assert.equal(householdGoodsEvidence(local, { interstate: false }), 'state_listed_local');
    assert.equal(rankMoversForPickup([local], miami, null, { interstate: false }).length, 1);
    assert.deepEqual(rankMoversForPickup([local], miami, null, { interstate: true }), []);
    assert.equal(hasInterstateAuthority(local), false);
  });

  it('profile metadata does not read unknown authority as active', () => {
    const d = profileSeoDescription(
      {
        name: 'Unknown Authority Moving',
        usdotNumber: '3100007',
        entityType: 'Carrier',
        services: ['Carrier'],
        authorityActive: null,
      },
      'fmcsa_cargo'
    );
    assert.doesNotMatch(d, /with active authority/);
    assert.match(d, /not confirmed/);
  });
});

describe('unknown values stay unknown', () => {
  it('unknown shipments stay unknown, not 1, and unknown out-of-service is not false', () => {
    const c = company({ id: 'u', slug: 'u', name: 'U Moving', fmcsaShipments: 0, outOfService: undefined });
    assert.equal(c.fmcsaShipments, null);
    assert.equal(c.outOfService, null);
    const known = company({ id: 'k', slug: 'k', name: 'K Moving', fmcsaShipments: 0, outOfService: false });
    assert.equal(known.outOfService, false);
  });

  it('the complaint sort is gone: an old link sorts by name, and missing counts never lead', () => {
    const unknown = company({
      id: 'b',
      slug: 'b',
      name: 'B Unknown',
      usdotNumber: '3100008',
      fmcsaComplaints: 0,
      fmcsaShipments: 1000,
    });
    const recorded = company({
      id: 'a',
      slug: 'a',
      name: 'A Recorded',
      usdotNumber: '3100009',
      fmcsaComplaints: 3,
      fmcsaComplaintsRecorded: true,
      fmcsaShipments: 5000,
    });
    const sorted = filterCompanies([unknown, recorded], { sort: 'complaints' });
    assert.deepEqual(sorted.map((c) => c.slug), ['a', 'b']);
    const parsed = directoryFiltersFromSearchParams({ sort: 'complaints' });
    assert.notEqual(parsed.sort, 'complaints');
  });

  it('no sort option, query order or DTO offers a complaint ratio', () => {
    for (const file of [
      'components/directory/directory-client.tsx',
      'components/directory/auto-transport-directory-client.tsx',
    ]) {
      const source = readFileSync(file, 'utf8');
      assert.doesNotMatch(source, /value: 'complaints'/, file);
      assert.doesNotMatch(source, /Lowest Complaint Ratio/, file);
    }
    const directory = readFileSync('components/directory/directory-client.tsx', 'utf8');
    assert.doesNotMatch(directory, /Complaints \/1k/);
    const query = readFileSync('lib/directory/query-db-directory-page.ts', 'utf8');
    assert.doesNotMatch(query, /order\('fmcsa_complaints'/);
    const dto = prepareCompaniesForDirectoryClient([
      company({ id: 'd', slug: 'd', name: 'D Moving', fmcsaShipments: 4321 }),
    ]);
    assert.equal(dto[0]?.fmcsaShipments, null);
  });

  it('directory metadata does not claim every listing has active authority', () => {
    for (const file of ['app/(move)/companies/page.tsx', 'lib/seo/build-directory-list-schema.ts']) {
      const source = readFileSync(file, 'utf8');
      assert.doesNotMatch(source, /interstate movers with active operating authority/, file);
      assert.doesNotMatch(source, /Optional sorts include[^']*complaints/, file);
    }
    const schema = readFileSync('lib/seo/build-directory-list-schema.ts', 'utf8');
    assert.doesNotMatch(schema, /name: 'FMCSA-licensed interstate movers'/);
  });
});
