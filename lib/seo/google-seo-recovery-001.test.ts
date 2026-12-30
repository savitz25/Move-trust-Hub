/**
 * MOVE-GOOGLE-SEO-RECOVERY-001 regression suite.
 *
 *   npx tsx --require ./scripts/stub-server-only.cjs --test lib/seo/google-seo-recovery-001.test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { resolveDirectOrShopperBrand, shopperBrandForRequestedSlug } from '@/lib/companies/shopper-brand';
import { authorityLabel } from '@/lib/company/research-profile';
import { stripPublicReputationScore } from '@/lib/directory/public-company-payload';
import {
  applyRegulatoryEvidenceToCompany,
  coverageCopyForRegulatoryEvidence,
  resolveRegulatoryEvidence,
  resolveRegulatoryEvidenceFromCompany,
  SAFER_AUDIT_COVERAGE,
} from '@/lib/fmcsa/regulatory-evidence';
import { bundledSaferHhgAudit } from '@/lib/fmcsa/safer-hhg-audit-20261223';
import { resolveCompanyCoverageDisplay } from '@/lib/map/resolve-company-coverage-display';
import { buildCompanyDirectorySchemaGraph } from '@/lib/seo/build-company-directory-schema';
import {
  AUTO_TRANSPORT_PROFILE_REDIRECTS,
  autoTransportProfileHref,
  autoTransportProfileRedirects,
  isRedirectedAutoTransportSlug,
} from '@/lib/seo/auto-transport-profile-redirects';
import { profileIndexDecisionForPublishedRecord } from '@/lib/seo/profile-index-policy';
import { mapCompanyRow } from '@/lib/supabase/queries/companies';
import type { Company } from '@/types';

const ROOT = join(__dirname, '..', '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

/** Third-party rating, verified-listing and complaint-ratio claims (item 1). */
const OUTDATED_CLAIM =
  /google (reviews?|ratings?)|\bBBB\b|trustpilot|fmcsa[- ]verified|verified listings?|complaint[- ]ratios?/i;

describe('item 1: outdated third-party and verified-listing claims', () => {
  it('no moving-to destination content carries them (indexed or noindexed)', () => {
    const dir = join(ROOT, 'lib/destinations/content');
    const offenders = readdirSync(dir)
      .filter((file) => file.endsWith('.ts'))
      .filter((file) => OUTDATED_CLAIM.test(readFileSync(join(dir, file), 'utf8')));
    assert.deepEqual(offenders, []);
  });

  it('no county research file carries them', () => {
    const offenders = readdirSync(join(ROOT, 'data'))
      .filter((file) => file.endsWith('-county-research.ts'))
      .filter((file) => OUTDATED_CLAIM.test(read(`data/${file}`)));
    assert.deepEqual(offenders, []);
  });

  it('shared page and component copy no longer makes the claims', () => {
    for (const path of [
      'app/(move)/(marketing)/about/page.tsx',
      'app/(move)/for-movers/page.tsx',
      'app/(move)/(marketing)/resources/fmcsa/page.tsx',
      'app/(move)/(marketing)/moving-to/south-carolina/page.tsx',
      'components/local-movers/county-editorial-trust.tsx',
      'components/local-movers/county-jump-to-movers.tsx',
      'components/destinations/destination-quote-cta.tsx',
      'lib/seo/build-city-hub-schema.ts',
    ]) {
      assert.doesNotMatch(read(path), OUTDATED_CLAIM, path);
      assert.doesNotMatch(read(path), /Verified Movers/, path);
    }
    assert.doesNotMatch(read('app/(move)/(marketing)/resources/how-to-choose/page.tsx'), /BBB letter/);
    assert.doesNotMatch(read('components/local-movers/state-hub/state-resource-hub.tsx'), /`\$\{totalMoverListings\}\+ Verified Movers`/);
  });
});

function company(extra: Partial<Company> = {}): Company {
  return {
    id: 'c1', slug: 'acme-moving', name: 'Acme Moving', usdotNumber: '1234567', mcNumber: '',
    headquarters: 'Boise, ID', services: ['Full Service'],
    shortDescription: 'Top-rated mover known for exceptional, award-winning service.',
    description: 'The most trusted name in moving.',
    ...extra,
  } as Company;
}

describe('item 3: structured data', () => {
  it('a listed mover has no Move Trust Hub parentOrganization and no marketing description', () => {
    const graph = buildCompanyDirectorySchemaGraph(company())['@graph'] as Array<Record<string, unknown>>;
    const mover = graph.find((node) => String(node['@id']).endsWith('#company'))!;
    assert.equal(mover.parentOrganization, undefined);
    assert.doesNotMatch(String(mover.description), /top-rated|exceptional|award|trusted/i);
    assert.match(String(mover.description), /research profile on Move Trust Hub/);
  });

  it('county and city-hub mover nodes never emit the mover shortDescription', () => {
    assert.doesNotMatch(read('lib/local-movers/schema-helpers.ts'), /node\.description\s*=\s*description/);
    assert.doesNotMatch(read('lib/seo/build-city-hub-schema.ts'), /description:\s*mover\.shortDescription/);
  });
});

describe('item 4: sitemap and profile indexing basis', () => {
  it('the core route list is de-duplicated before it becomes sitemap entries', () => {
    assert.match(read('app/sitemap.ts'), /\[\.\.\.new Set\(coreStaticRoutes\)\]/);
  });

  it('a profile with no published record is not indexed', () => {
    const decision = profileIndexDecisionForPublishedRecord(undefined);
    assert.equal(decision.index, false);
    assert.equal(decision.reason, 'no_published_record');
  });

  it('the profile page decides indexing from the published record, not the seed-merged profile', () => {
    const page = read('app/(move)/companies/[slug]/page.tsx');
    assert.equal((page.match(/profileIndexDecisionForPublishedRecord\(/g) ?? []).length, 2);
    assert.doesNotMatch(page, /profileIndexDecision\(company\)/);
  });
});

describe('item 5: brand routes use the released #316 resolver', () => {
  const rows: Record<string, { slug: string; usdotNumber: string }> = {
    'dot-125563': { slug: 'dot-125563', usdotNumber: '125563' },
    'dot-70851': { slug: 'dot-70851', usdotNumber: '70851' },
  };
  const load = async (key: string) => rows[key];

  it('brand slugs and aliases resolve to the brand USDOT record', async () => {
    assert.equal((await resolveDirectOrShopperBrand('mayflower-transit', load))?.usdotNumber, '125563');
    assert.equal((await resolveDirectOrShopperBrand('north-american-van-lines', load))?.usdotNumber, '70851');
    assert.equal(shopperBrandForRequestedSlug('north-american-moving-storage')?.usdot, '70851');
  });

  it('a brand slug over another USDOT is not the brand', async () => {
    const wrong = async (key: string) => (key === 'dot-125563' ? { slug: key, usdotNumber: '9999999' } : undefined);
    assert.equal(await resolveDirectOrShopperBrand('mayflower-transit', wrong), undefined);
  });

  it('the published-record lookup delegates to the released resolver; no second brand lookup', () => {
    const source = read('lib/data-server.ts');
    // Both the profile and its index decision call the released resolver with one cached loader.
    assert.equal((source.match(/resolveDirectOrShopperBrand\(requested, loadPublishedRow\)/g) ?? []).length, 2);
    assert.doesNotMatch(source, /shopperBrandForRequestedSlug|shopperBrandFor\(/);
  });
});

describe('item 7: duplicate auto-transport pages', () => {
  it('eight USDOT-verified permanent redirects, each to the same slug profile', () => {
    assert.equal(AUTO_TRANSPORT_PROFILE_REDIRECTS.length, 8);
    for (const row of AUTO_TRANSPORT_PROFILE_REDIRECTS) assert.match(row.usdot, /^\d+$/, row.slug);
    for (const row of autoTransportProfileRedirects()) {
      assert.equal(row.permanent, true);
      assert.equal(row.destination, row.source.replace('/auto-transport/', '/companies/'));
    }
    assert.equal(new Set(AUTO_TRANSPORT_PROFILE_REDIRECTS.map((row) => row.slug)).size, 8);
  });

  it('internal links go straight to the profile; other slugs are unchanged', () => {
    assert.equal(autoTransportProfileHref('montway-auto-transport'), '/companies/montway-auto-transport');
    assert.equal(autoTransportProfileHref('some-new-carrier'), '/auto-transport/some-new-carrier');
    assert.equal(isRedirectedAutoTransportSlug('Montway-Auto-Transport'), true);
    // Name-only matches are deferred, not guessed.
    for (const slug of ['nexus-auto-transport', 'roadrunner-auto-transport', 'uship', 'mercury-auto-transport']) {
      assert.equal(isRedirectedAutoTransportSlug(slug), false, slug);
      assert.equal(autoTransportProfileHref(slug), `/auto-transport/${slug}`);
    }
  });

  it('the redirected pages leave the sitemap and next.config wires the redirects', () => {
    assert.match(read('app/sitemap.ts'), /!isRedirectedAutoTransportSlug\(company\.slug\)/);
    assert.match(read('next.config.ts'), /\.\.\.autoTransportProfileRedirects\(\)/);
  });
});

describe('item 2: Dec 23 SAFER household-goods audit', () => {
  it('the reverse-error USDOTs read as authorized household-goods movers, dated', () => {
    for (const usdot of ['3701446', '3509254']) {
      const audit = bundledSaferHhgAudit(usdot);
      assert.equal(audit?.category, 'authorized_hhg_mover', usdot);
      assert.equal(audit?.outOfService, false);
      assert.equal(audit?.saferDataAsOf, '12/21/2026');
      assert.match(String(audit?.lookedUpAt), /^2026-12-23T/);
    }
  });

  it('a USDOT the audit did not look up stays unknown', () => {
    assert.equal(bundledSaferHhgAudit('1'), null);
    assert.equal(bundledSaferHhgAudit(''), null);
  });

  it('mapCompanyRow uses the bundled audit only when no audit is stored', () => {
    const stale = {
      id: 'x', slug: 'the-interstate-movers', name: 'Interstate Movers', usdot_number: '3701446',
      fmcsa_raw: { dotNumber: 3701446, legalName: 'INTERSTATE MOVERS LLC', allowedToOperate: 'N' },
    };
    const mapped = mapCompanyRow(stale);
    assert.equal(mapped.saferHhgAuditCategory, 'authorized_hhg_mover');
    assert.match(String(mapped.saferHhgAuditLookedUpAt), /^2026-12-23T/);

    const stored = mapCompanyRow({
      ...stale,
      fmcsa_raw: { ...stale.fmcsa_raw, _safer_hhg_audit: { category: 'general_freight_only', usdot: '3701446' } },
    });
    assert.equal(stored.saferHhgAuditCategory, 'general_freight_only');

    assert.equal(mapCompanyRow({ ...stale, usdot_number: '1' }).saferHhgAuditCategory, null);
    // Identity gate: a row on the USDOT under another business name, or with no record, gets nothing.
    assert.equal(mapCompanyRow({ ...stale, name: 'Unknown Movers' }).saferHhgAuditCategory, null);
    assert.equal(mapCompanyRow({ ...stale, fmcsa_raw: null }).saferHhgAuditCategory, null);
    assert.equal(
      mapCompanyRow({ ...stale, fmcsa_raw: { ...stale.fmcsa_raw, dotNumber: 9999999 } }).saferHhgAuditCategory,
      null
    );
  });

  // Production rows (Ask baseline 2026-12-29): stale census says not allowed to operate.
  const PRODUCTION_ROWS = [
    {
      id: 'a', slug: 'the-interstate-movers', name: 'Interstate Movers', usdot_number: '3701446',
      mc_number: '1295304', fmcsa_legal_name: 'CREDO ENTERPRISE LLC', entity_type: 'Carrier',
      fmcsa_last_checked: '2026-11-10T06:01:40.674+00:00', coverage: null,
      fmcsa_raw: {
        dotNumber: 3701446, legalName: 'CREDO ENTERPRISE LLC', dbaName: 'INTERSTATE MOVERS',
        allowedToOperate: 'N', commonAuthorityStatus: 'A',
      },
    },
    {
      id: 'b', slug: 'nlj-logisitics-llc', name: 'Nlj Logisitics LLC', usdot_number: '3509254',
      mc_number: '1161008', fmcsa_legal_name: 'NLJ LOGISITICS LLC', entity_type: 'Carrier',
      fmcsa_last_checked: '2026-11-10T06:01:40.674+00:00', coverage: null,
      fmcsa_raw: { dotNumber: 3509254, legalName: 'NLJ LOGISITICS LLC', allowedToOperate: 'N' },
    },
  ];

  it('3701446 and 3509254: current household-goods carrier on every public surface', () => {
    for (const row of PRODUCTION_ROWS) {
      const company = applyRegulatoryEvidenceToCompany(mapCompanyRow(row));
      const evidence = resolveRegulatoryEvidenceFromCompany(company);
      assert.equal(evidence.interstateHhgAuthority, 'current', row.usdot_number);
      assert.equal(evidence.authorityActive, true);
      assert.equal(evidence.role, 'Carrier');
      assert.equal(evidence.roleHeadline, null);
      assert.match(evidence.interstateHhgAuthorityDetail, /SAFER household-goods check, Dec 23, 2026/);
      assert.equal(authorityLabel(company), 'Current authority recorded');
      // Profile service coverage and Compare coverage.
      const coverage = resolveCompanyCoverageDisplay({
        coverage: coverageCopyForRegulatoryEvidence(company.coverage, evidence),
        headquarters: company.headquarters,
        role: evidence.role,
        interstateHhgAuthority: evidence.interstateHhgAuthority,
      }).description;
      assert.doesNotMatch(coverage, /inactive|not authorized|no active/i);
      // Public DTO (directory cards, Compare, Quote Check): no fmcsaRaw, same answer.
      const dto = stripPublicReputationScore(company) as Company;
      assert.equal(dto.fmcsaRaw, undefined);
      assert.equal(dto.saferHhgAuditCategory, 'authorized_hhg_mover');
      assert.equal(resolveRegulatoryEvidenceFromCompany(dto).interstateHhgAuthority, 'current');
      assert.equal(resolveRegulatoryEvidenceFromCompany(dto).authorityActive, true);
      // Mover-details email reads resolveRegulatoryEvidence(company).
      assert.equal(resolveRegulatoryEvidence(company).interstateHhgAuthority, 'current');
    }
  });

  it('a census check newer than the audit decides again; an unlisted USDOT stays as it was', () => {
    const later = mapCompanyRow({ ...PRODUCTION_ROWS[1], fmcsa_last_checked: '2027-01-05T00:00:00Z' });
    assert.equal(resolveRegulatoryEvidenceFromCompany(later).interstateHhgAuthority, 'inactive');
    const unlisted = mapCompanyRow({
      ...PRODUCTION_ROWS[1], usdot_number: '1', fmcsa_raw: { ...PRODUCTION_ROWS[1].fmcsa_raw, dotNumber: 1 },
    });
    assert.equal(unlisted.saferHhgAuditCategory, null);
    assert.equal(resolveRegulatoryEvidenceFromCompany(unlisted).interstateHhgAuthority, 'inactive');
  });

  const base = {
    name: 'Example Movers', usdotNumber: '123', fmcsaLastChecked: '2026-11-01T00:00:00Z',
    saferHhgAuditLookedUpAt: '2026-12-23T15:00:00-05:00', saferHhgAuditOutOfService: false,
  };
  const activeCarrierRaw = { dotNumber: 123, commonAuthorityStatus: 'A', carrierOperation: 'Interstate' };

  it('carrier and broker stay distinct', () => {
    const broker = resolveRegulatoryEvidence({ ...base, saferHhgAuditCategory: 'broker_hhg_only' });
    assert.equal(broker.role, 'Broker');
    assert.equal(broker.interstateHhgAuthority, 'broker_record');
    assert.match(coverageCopyForRegulatoryEvidence('', broker), /^Broker authority only/);
    const carrier = resolveRegulatoryEvidence({ ...base, saferHhgAuditCategory: 'authorized_hhg_mover' });
    assert.equal(carrier.role, 'Carrier');
    assert.equal(carrier.interstateHhgAuthority, 'current');
  });

  it('freight-only, forwarder and unknown records withdraw a claim and never grant one', () => {
    const freight = resolveRegulatoryEvidence({
      ...base, fmcsaRaw: activeCarrierRaw, saferHhgAuditCategory: 'general_freight_only',
    });
    assert.notEqual(freight.interstateHhgAuthority, 'current');
    assert.equal(coverageCopyForRegulatoryEvidence('Continental US', freight), SAFER_AUDIT_COVERAGE.generalFreight);
    assert.equal(coverageCopyForRegulatoryEvidence('Northeast', freight), 'Northeast');
    const forwarder = resolveRegulatoryEvidence({ ...base, saferHhgAuditCategory: 'hhg_freight_forwarder' });
    assert.notEqual(forwarder.interstateHhgAuthority, 'current');
    assert.notEqual(forwarder.authorityActive, true);
    const unknown = resolveRegulatoryEvidence({
      ...base, fmcsaRaw: activeCarrierRaw, saferHhgAuditCategory: 'unknown_inactive_record',
    });
    assert.equal(unknown.interstateHhgAuthority, 'unknown');
    assert.equal(unknown.interstateHhgAuthorityLabel, 'Unknown');
  });

  it('not authorized or out of service: not current, with matching coverage', () => {
    const none = resolveRegulatoryEvidence({
      ...base, fmcsaRaw: activeCarrierRaw, saferHhgAuditCategory: 'not_authorized_or_oos',
    });
    assert.equal(none.authorityActive, false);
    assert.equal(none.interstateHhgAuthority, 'not_current');
    assert.equal(coverageCopyForRegulatoryEvidence('Northeast', none), SAFER_AUDIT_COVERAGE.notAuthorized);
    const oos = resolveRegulatoryEvidence({
      ...base, saferHhgAuditCategory: 'authorized_hhg_mover', saferHhgAuditOutOfService: true,
    });
    assert.equal(oos.authorityActive, false);
    assert.equal(oos.authorityStatusText, 'Out-of-service order reported');
    const display = resolveCompanyCoverageDisplay({
      coverage: coverageCopyForRegulatoryEvidence('Continental US', oos),
      interstateHhgAuthority: oos.interstateHhgAuthority,
    });
    assert.equal(display.description, SAFER_AUDIT_COVERAGE.outOfService);
    assert.equal(display.coveredStateSlugs.size, 0);
  });

  it('an unverified audit or none changes nothing', () => {
    const plain = resolveRegulatoryEvidence({ ...base, saferHhgAuditCategory: null });
    const unverified = resolveRegulatoryEvidence({ ...base, saferHhgAuditCategory: 'unverified' });
    assert.equal(plain.interstateHhgAuthority, 'unknown');
    assert.equal(unverified.interstateHhgAuthority, 'unknown');
    assert.equal(unverified.saferAuditCoverage, null);
  });

  it('the bundled audit stays server-side; Ask and the directory share one row rule', () => {
    assert.match(read('lib/fmcsa/safer-hhg-audit-20261223.ts'), /^import 'server-only';/);
    assert.doesNotMatch(read('lib/fmcsa/regulatory-evidence.ts'), /safer-hhg-audit-20261223|safer-hhg-audit-20261223\.json/);
    for (const dir of ['components', 'app']) {
      const hits = readdirSync(join(ROOT, dir), { recursive: true })
        .map(String)
        .filter((file) => /\.(ts|tsx)$/.test(file))
        .filter((file) => /safer-hhg-audit-20261223/.test(read(join(dir, file))));
      assert.deepEqual(hits, [], dir);
    }
    assert.match(read('lib/supabase/queries/companies.ts'), /saferHhgAuditForRow\(/);
    assert.match(read('lib/move-ask/execute.ts'), /saferHhgAuditForRow\(/);
  });
});
