/**
 * MOVE-SEO-RELIABILITY-001E: the authority evidence contract and catalog identity.
 *
 * Every case goes through the public row mapper (mapCompanyRow) or the directory merge, and is
 * asserted on what a visitor or crawler receives: type badges, the FMCSA badge state, the
 * serialized directory DTO, the in-memory verified filter, the withheld database verified filter,
 * household-goods evidence, and interstate and same-state shortlists.
 *
 * Blocker A (B2's seven fixtures): cases 1-6 never confirm interstate authority; case 7 does.
 * Blocker B: a USDOT shared with another business never joins the two, and never carries a
 * reviewed SAFER snapshot, an MC or authority across.
 */
import assert from 'node:assert/strict';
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
import { filterCompanies } from '@/lib/directory/filter-companies';
import {
  mergeDirectoryCompanies,
  mergeEnrichmentOntoProfile,
  sameDirectoryBusiness,
} from '@/lib/directory/merge-directory';
import { companyMatchesServiceFilter } from '@/lib/directory/service-filter';
import {
  fmcsaRecordAuthority,
  hasConfirmedInterstateAuthority,
} from '@/lib/fmcsa/interstate-authority';
import { resolveRegulatoryEvidenceFromCompany } from '@/lib/fmcsa/regulatory-evidence';
import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import {
  collectShortlist,
  hasInterstateAuthority,
  householdGoodsEvidence,
  isDefaultActiveAuthorityCarrier,
} from '@/lib/home/rank-movers-for-route';
import { householdGoodsAuthorityOnFile } from '@/lib/home/resolve-route-from-zip';
import { companyToLocalMover } from '@/lib/local-movers/company-to-local-mover';
import { countyCardAuthorityConfirmed } from '@/lib/local-movers/county-card-authority';
import { resolveProviderEligibility } from '@/lib/provider/eligibility';
import { mapCompanyRow } from '@/lib/supabase/queries/companies';
import { canShowVerifiedBadge } from '@/lib/trust/company-display-policy';
import { getCompanyVerificationStatus } from '@/lib/trust/verification-status';
import type { Company } from '@/types';

const miami: UsZipPlace = {
  zip: '33101', lat: 25.7791, lng: -80.1978, city: 'Miami',
  stateCode: 'FL', stateName: 'Florida', stateSlug: 'florida',
} as UsZipPlace;

const CHECKED = '2026-12-01T00:00:00Z';
const AUTHORITY_EVIDENCE = new Set(['safer_hhg_audit', 'reviewed_safer', 'active_operating_authority']);
const HHG = { cargoCarried: [{ cargoClassDesc: 'Household Goods' }] };

function row(usdot: string, slug: string, extra: Record<string, unknown> = {}) {
  return {
    id: slug,
    slug,
    name: `${slug.replace(/-/g, ' ')}`,
    headquarters: 'Miami, FL',
    usdot_number: usdot,
    mc_number: '',
    service_scope: 'interstate',
    entity_type: 'Carrier',
    services: ['Full Service', 'Carrier'],
    coverage: 'Continental US',
    authority_active: true,
    out_of_service: false,
    fmcsa_last_checked: CHECKED,
    publication_state: 'PUBLISHABLE',
    is_verified: true,
    ...extra,
  };
}

/** B2's seven fixtures, as stored rows. Cases 1-6 must not confirm; case 7 must. */
const fixtures: Array<{ id: number; label: string; row: Record<string, unknown>; confirmed: boolean }> = [
  {
    id: 1,
    label: 'allowed to operate, but no active authority code',
    row: row('3990001', 'case-1-no-authority-code', {
      fmcsa_raw: { dotNumber: 3990001, statusCode: 'A', allowedToOperate: 'Y', ...HHG },
    }),
    confirmed: false,
  },
  {
    id: 1,
    label: 'allowed to operate, authority codes present and none active',
    row: row('3990011', 'case-1b-codes-not-active', {
      fmcsa_raw: {
        dotNumber: 3990011, statusCode: 'A', allowedToOperate: 'Y',
        commonAuthorityStatus: 'N', contractAuthorityStatus: 'N', brokerAuthorityStatus: 'N', ...HHG,
      },
    }),
    confirmed: false,
  },
  {
    id: 2,
    label: 'failed-lookup timestamp and complaint metadata only',
    row: row('3990002', 'case-2-failed-lookup', {
      fmcsa_raw: null,
      fmcsa_complaints: 4,
      complaints_last_36m: 4,
    }),
    confirmed: false,
  },
  {
    id: 3,
    label: 'failed-lookup raw object without a carrier record',
    row: row('3990003', 'case-3-failed-raw', {
      fmcsa_raw: { error: 'No carrier found', _complaints: { count: 2 }, fetchedAt: CHECKED },
    }),
    confirmed: false,
  },
  {
    id: 4,
    label: 'raw carrier record for a different USDOT',
    row: row('3990004', 'case-4-foreign-record', {
      fmcsa_raw: {
        dotNumber: 3999444, statusCode: 'A', allowedToOperate: 'Y', commonAuthorityStatus: 'A', ...HHG,
      },
    }),
    confirmed: false,
  },
  {
    id: 5,
    label: 'matching carrier with inactive authority',
    row: row('3990005', 'case-5-inactive-authority', {
      fmcsa_raw: {
        dotNumber: 3990005, statusCode: 'A', allowedToOperate: 'Y',
        commonAuthorityStatus: 'I', contractAuthorityStatus: 'I', brokerAuthorityStatus: 'N', ...HHG,
      },
    }),
    confirmed: false,
  },
  {
    id: 6,
    label: 'state-only registration without federal authority',
    row: row('', 'case-6-state-only', {
      service_scope: 'intrastate',
      entity_type: null,
      services: ['Local Mover'],
      fmcsa_last_checked: null,
      fmcsa_raw: null,
    }),
    confirmed: false,
  },
  {
    id: 7,
    label: 'matching carrier with active authority and household-goods evidence',
    row: row('3990007', 'case-7-supported', {
      fmcsa_raw: {
        dotNumber: 3990007, legalName: 'CASE SEVEN MOVERS LLC', statusCode: 'A', allowedToOperate: 'Y',
        commonAuthorityStatus: 'A', contractAuthorityStatus: 'N', brokerAuthorityStatus: 'N', ...HHG,
      },
    }),
    confirmed: true,
  },
];

const mapped = fixtures.map((fixture) => ({ ...fixture, company: mapCompanyRow(fixture.row) }));

function interstateBadge(company: Company): boolean {
  return resolveCompanyTypeBadgesFromCompany(company).some((badge) => /interstate/i.test(badge.label));
}

describe('001E Blocker A: B2 authority fixtures through the consumer outputs', () => {
  for (const { id, label, company, confirmed } of mapped) {
    it(`case ${id}: ${label} -> ${confirmed ? 'confirmed' : 'not confirmed'}`, () => {
      const tag = `case ${id} (${label})`;
      // The mapped Company and the resolver agree.
      assert.equal(company.authorityActive === true, confirmed, `${tag}: authorityActive`);
      assert.equal(resolveRegulatoryEvidenceFromCompany(company).authorityActive === true, confirmed, tag);
      // Directory and profile badges.
      assert.equal(interstateBadge(company), confirmed, `${tag}: Interstate badge`);
      assert.equal(canShowVerifiedBadge(company), confirmed, `${tag}: verified badge`);
      assert.equal(getCompanyVerificationStatus(company).fmcsa === 'verified', confirmed, `${tag}: FMCSA badge`);
      // Eligibility.
      assert.equal(hasConfirmedInterstateAuthority(company), confirmed, `${tag}: contract`);
      assert.equal(hasInterstateAuthority(company), confirmed, `${tag}: interstate authority`);
      assert.equal(isDefaultActiveAuthorityCarrier(company), confirmed, `${tag}: shortlist carrier`);
      assert.equal(resolveProviderEligibility(company).interstateHhgCarrier, confirmed, `${tag}: provider`);
      // An authority-type evidence label only when confirmed. (A household-goods cargo class on
      // the matched record is a fact, not authority, and does not confirm the route.)
      const evidence = householdGoodsEvidence(company, { interstate: true });
      assert.equal(
        AUTHORITY_EVIDENCE.has(String(evidence)) ||
          (evidence === 'fmcsa_cargo' && hasConfirmedInterstateAuthority(company)),
        confirmed,
        `${tag}: household-goods authority evidence`
      );
      const interstate = collectShortlist([company], miami, null, { interstate: true, limit: 20 });
      assert.equal(interstate.confirmed.length === 1, confirmed, `${tag}: interstate shortlist`);
      const onFile = collectShortlist([company], miami, null, {
        interstate: true, limit: 20, includeUnconfirmed: true,
      });
      for (const shown of [...onFile.confirmed, ...onFile.hidden]) {
        assert.equal(householdGoodsAuthorityOnFile(shown), confirmed, `${tag}: authority on the card`);
      }
      // Serialized DTO: the browser gets the same answer, and no stored third-party value.
      const [dto] = prepareCompaniesForDirectoryClient([company]);
      assert.equal(dto!.authorityActive === true, confirmed, `${tag}: DTO authority`);
      assert.equal(interstateBadge(dto!), confirmed, `${tag}: badge from DTO`);
      assert.doesNotMatch(JSON.stringify(dto), /googleData|bbbRating|reviewCount|fmcsaRaw/, tag);
      // Profile description.
      if (!confirmed) {
        assert.doesNotMatch(profileSeoDescription(company), /with active authority/, tag);
      }
    });
  }

  it('the local-mover adapter and county cards read the same contract', () => {
    for (const { id, label, row: stored, confirmed } of fixtures) {
      const mover = companyToLocalMover(stored as Parameters<typeof companyToLocalMover>[0]);
      assert.equal(mover.authorityActive === true, confirmed, `case ${id} (${label})`);
      assert.equal(countyCardAuthorityConfirmed(mover), confirmed, `case ${id} county card`);
    }
  });

  it('the in-memory verified filter keeps exactly case 7, and its count matches', () => {
    const all = mapped.map((item) => item.company);
    const verified = filterCompanies(all, { onlyVerified: true, sort: 'name' });
    assert.deepEqual(verified.map((company) => company.slug), ['case-7-supported']);
  });

  it('the database verified filter is withheld rather than published unsupported', () => {
    assert.equal(directoryFiltersFromSearchParams({ verified: 'true' }).onlyVerified, false);
  });

  it('case 6 stays eligible for its own state, on state evidence, not federal', () => {
    const stateOnly = mapped.find((item) => item.id === 6)!.company;
    const sameState = collectShortlist([stateOnly], miami, null, {
      interstate: false,
      limit: 20,
      localSlugs: new Set([stateOnly.slug]),
    });
    assert.equal(sameState.confirmed.length, 1);
    assert.equal(hasInterstateAuthority(stateOnly), false);
  });

  it('a broker-only active record is authority, not a household-goods carrier', () => {
    const broker = mapCompanyRow(
      row('3990008', 'broker-only', {
        entity_type: 'Broker',
        services: ['Broker'],
        fmcsa_raw: { dotNumber: 3990008, statusCode: 'A', allowedToOperate: 'Y', brokerAuthorityStatus: 'A' },
      })
    );
    assert.deepEqual(fmcsaRecordAuthority(broker.fmcsaRaw, broker.usdotNumber), {
      active: true, carrier: false, broker: true,
    });
    assert.equal(isDefaultActiveAuthorityCarrier(broker), false);
    assert.equal(resolveProviderEligibility(broker).interstateHhgCarrier, false);
    assert.equal(householdGoodsEvidence(broker, { interstate: true }), null);
  });

  it('an out-of-service order on the matched record wins over active codes', () => {
    const oos = mapCompanyRow(
      row('3990009', 'record-oos', {
        fmcsa_raw: {
          dotNumber: 3990009, statusCode: 'A', allowedToOperate: 'Y', commonAuthorityStatus: 'A',
          oosDate: '2026-11-01', ...HHG,
        },
      })
    );
    assert.equal(oos.authorityActive, false);
    assert.equal(hasConfirmedInterstateAuthority(oos), false);
  });
});

// ---------------------------------------------------------------------------------------------
// Blocker B: conflicting and duplicate catalog identities.
// ---------------------------------------------------------------------------------------------

const catalog = Object.values(activeDirectoryMovers).map(snapshotMoverToDirectoryCompany);
const bySlug = (slug: string) => {
  const found = catalog.find((company) => company.slug === slug);
  assert.ok(found, `snapshot has ${slug}`);
  return found!;
};

const ATLAS_RAW = {
  dotNumber: 125550, legalName: 'ATLAS VAN LINES INC', statusCode: 'A', allowedToOperate: 'Y',
  commonAuthorityStatus: 'A', contractAuthorityStatus: 'A', brokerAuthorityStatus: 'A', ...HHG,
};

function unifiedFrom(liveRows: Array<Record<string, unknown>>): Company[] {
  return mergeDirectoryCompanies(liveRows.map((item) => mapCompanyRow(item)), catalog, {
    unmatchedCatalog: withholdUnmatchedListing,
  });
}

function assertResearchListingOnly(company: Company, tag: string) {
  assert.equal(company.catalogListingOnly, true, `${tag}: research listing`);
  assert.equal(company.usdotNumber, '', `${tag}: USDOT withheld`);
  assert.equal(company.mcNumber, '', `${tag}: MC withheld`);
  assert.equal(company.authorityActive, null, `${tag}: authority`);
  assert.equal(company.entityType, null, `${tag}: role`);
  assert.deepEqual(resolveCompanyTypeBadgesFromCompany(company), [], `${tag}: badges`);
  assert.equal(hasConfirmedInterstateAuthority(company), false, `${tag}: contract`);
  assert.equal(resolveRegulatoryEvidenceFromCompany(company).citeSnapshot, false, `${tag}: snapshot`);
  assert.equal(canShowVerifiedBadge(company), false, `${tag}: verified`);
  const [dto] = prepareCompaniesForDirectoryClient([company]);
  assert.equal(dto!.catalogListingOnly, true, `${tag}: DTO keeps the flag`);
  assert.equal(dto!.usdotNumber, '', `${tag}: DTO USDOT`);
  assert.deepEqual(resolveCompanyTypeBadgesFromCompany(dto!), [], `${tag}: DTO badges`);
  for (const role of ['Carrier', 'Broker', 'Carrier / Broker'] as const) {
    assert.equal(companyMatchesServiceFilter(company, role), false, `${tag}: ${role} filter`);
  }
}

describe('001E Blocker B: duplicate and conflicting catalog identities', () => {
  it('the snapshot holds the conflicting entries B2 named', () => {
    for (const [slug, usdot] of [
      ['a-c-white-transfer-storage', '125550'],
      ['atlas-van-lines', '125550'],
      ['secure-moving-storage', '70719'],
      ['wheaton-world-wide', '70719'],
      ['northern-michigan-moving', '1398726'],
      ['northern-michigan-moving-2', '1398726'],
    ]) {
      assert.equal(bySlug(slug).usdotNumber.replace(/\D/g, ''), usdot, slug);
    }
  });

  it('a shared USDOT alone never makes two businesses one', () => {
    assert.equal(sameDirectoryBusiness(bySlug('a-c-white-transfer-storage'), bySlug('atlas-van-lines')), false);
    assert.equal(sameDirectoryBusiness(bySlug('secure-moving-storage'), bySlug('wheaton-world-wide')), false);
    assert.equal(
      sameDirectoryBusiness(bySlug('northern-michigan-moving'), bySlug('northern-michigan-moving-2')),
      true,
      'same USDOT and same name is one business'
    );
  });

  it('with no live rows: every catalog identity is a research listing, duplicates collapse', () => {
    const unified = unifiedFrom([]);
    for (const slug of ['a-c-white-transfer-storage', 'atlas-van-lines', 'secure-moving-storage', 'wheaton-world-wide']) {
      const listing = unified.find((company) => company.slug === slug);
      assert.ok(listing, `${slug} stays listed`);
      assertResearchListingOnly(listing!, slug);
    }
    const northern = unified.filter((company) => company.name === 'Northern Michigan Moving');
    assert.equal(northern.length, 1, 'duplicate Northern Michigan Moving entries are one listing');
    assertResearchListingOnly(northern[0]!, 'Northern Michigan Moving');
    // Catalog-only merges never become a live-looking object.
    for (const company of unified) assert.equal(company.catalogListingOnly, true, company.slug);
    assert.equal(
      unified.length,
      new Set(unified.map((company) => company.slug)).size,
      'no duplicate slugs'
    );
  });

  it('A.C. White is not Atlas: Atlas keeps its own evidence, A.C. White gets none of it', () => {
    const unified = unifiedFrom([
      row('125550', 'atlas-van-lines', { name: 'Atlas Van Lines', mc_number: '79658', fmcsa_raw: ATLAS_RAW }),
    ]);
    const atlas = unified.filter((company) => company.slug === 'atlas-van-lines');
    assert.equal(atlas.length, 1);
    assert.equal(atlas[0]!.catalogListingOnly, undefined);
    assert.equal(hasConfirmedInterstateAuthority(atlas[0]!), true, 'Atlas: supported');
    assert.equal(resolveRegulatoryEvidenceFromCompany(atlas[0]!).citeSnapshot, true, 'Atlas: its snapshot');

    const acWhite = unified.find((company) => company.slug === 'a-c-white-transfer-storage');
    assert.ok(acWhite, 'A.C. White stays a listing');
    assertResearchListingOnly(acWhite!, 'A.C. White');
    const interstate = collectShortlist(unified, miami, null, { interstate: true, limit: 500 });
    assert.equal(interstate.confirmed.some((company) => company.slug === 'a-c-white-transfer-storage'), false);
  });

  it('Secure Moving & Storage is not Wheaton', () => {
    const unified = unifiedFrom([
      row('70719', 'wheaton-world-wide', {
        name: 'Wheaton World Wide Moving',
        fmcsa_raw: { ...ATLAS_RAW, dotNumber: 70719, legalName: 'WHEATON VAN LINES INC' },
      }),
    ]);
    const secure = unified.find((company) => company.slug === 'secure-moving-storage');
    assert.ok(secure);
    assertResearchListingOnly(secure!, 'Secure Moving & Storage');
    const wheaton = unified.find((company) => company.slug === 'wheaton-world-wide');
    assert.equal(wheaton!.usdotNumber.replace(/\D/g, ''), '70719');
    assert.equal(hasConfirmedInterstateAuthority(wheaton!), true);
  });

  it('a live "Unknown Movers" on Atlas USDOT 125550 gets no snapshot, MC or authority', () => {
    const unknown = row('125550', 'unknown-movers', {
      name: 'Unknown Movers',
      entity_type: 'Carrier',
      fmcsa_raw: null,
      authority_active: true,
    });
    const unified = unifiedFrom([
      row('125550', 'atlas-van-lines', { name: 'Atlas Van Lines', fmcsa_raw: ATLAS_RAW }),
      unknown,
    ]);
    const live = unified.filter((company) => company.usdotNumber.replace(/\D/g, '') === '125550');
    assert.deepEqual(live.map((company) => company.slug).sort(), ['atlas-van-lines', 'unknown-movers'],
      'neither live row is dropped for sharing a USDOT');
    const company = live.find((item) => item.slug === 'unknown-movers')!;
    const evidence = resolveRegulatoryEvidenceFromCompany(company);
    assert.equal(evidence.citeSnapshot, false, 'Atlas snapshot is not attached');
    assert.equal(evidence.mcDigits.includes('79658'), false);
    assert.equal(evidence.legalName === 'ATLAS VAN LINES INC', false);
    assert.equal(company.authorityActive, null);
    assert.equal(hasConfirmedInterstateAuthority(company), false);
    assert.equal(interstateBadge(company), false);
    assert.equal(canShowVerifiedBadge(company), false);
    const [dto] = prepareCompaniesForDirectoryClient([company]);
    assert.equal(hasConfirmedInterstateAuthority(dto!), false, 'the browser copy agrees');
    const interstate = collectShortlist(unified, miami, null, { interstate: true, limit: 500 });
    assert.equal(interstate.confirmed.some((item) => item.slug === 'unknown-movers'), false);
  });

  it('an Atlas-named live row with no FMCSA record keeps the reviewed snapshot (supported evidence)', () => {
    const [atlas] = unifiedFrom([
      row('125550', 'atlas-van-lines', { name: 'Atlas Van Lines', fmcsa_raw: null, authority_active: null }),
    ]).filter((company) => company.slug === 'atlas-van-lines');
    // Authority here is the reviewed SAFER snapshot's (it names Atlas), not a stored flag.
    assert.equal(atlas!.authorityActive, true);
    assert.equal(hasConfirmedInterstateAuthority(atlas!), true, 'the reviewed SAFER snapshot names Atlas');
    assert.equal(resolveRegulatoryEvidenceFromCompany(atlas!).citeSnapshot, true);
  });
});

describe('001E: seed and profile bases never supply authority', () => {
  it('a seed claiming authority and in-service status keeps neither when the live row is unknown', () => {
    const live = mapCompanyRow(row('3990010', 'seed-overlay', { fmcsa_raw: null, fmcsa_last_checked: null }));
    const seed = { ...live, id: 'seed', authorityActive: true, outOfService: false } as Company;
    const merged = mergeEnrichmentOntoProfile(seed, live);
    assert.equal(merged.authorityActive, null);
    assert.equal(merged.outOfService, null);
    assert.equal(hasConfirmedInterstateAuthority(merged), false);
    assert.equal(canShowVerifiedBadge(merged), false);
  });
});

