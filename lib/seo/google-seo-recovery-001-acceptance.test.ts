/**
 * MOVE-GOOGLE-SEO-RECOVERY-001 final acceptance findings (PR #318).
 *
 *   npx tsx --require ./scripts/stub-server-only.cjs --test lib/seo/google-seo-recovery-001-acceptance.test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { authorityLabel } from '@/lib/company/research-profile';
import { stripPublicReputationScore } from '@/lib/directory/public-company-payload';
import { hasConfirmedInterstateAuthority } from '@/lib/fmcsa/interstate-authority';
import {
  applyRegulatoryEvidenceToCompany,
  coverageCopyForRegulatoryEvidence,
  resolveRegulatoryEvidence,
  resolveRegulatoryEvidenceFromCompany,
} from '@/lib/fmcsa/regulatory-evidence';
import { saferHhgAuditForRow } from '@/lib/fmcsa/safer-hhg-audit-20261223';
import {
  BATCH_FMCSA_TIP_PREFIXES,
  isBatchTemplateCountyResearch,
} from '@/lib/local-movers/county-content-quality';
import { getRawCountyResearch } from '@/lib/local-movers/county-research';
import { resolveCompanyCoverageDisplay } from '@/lib/map/resolve-company-coverage-display';
import {
  AUTO_TRANSPORT_PROFILE_REDIRECTS,
  UNRESOLVED_AUTO_TRANSPORT_SLUGS,
  autoTransportProfileRedirects,
  isRedirectedAutoTransportSlug,
  isUnresolvedAutoTransportSlug,
} from '@/lib/seo/auto-transport-profile-redirects';
import { mapCompanyRow } from '@/lib/supabase/queries/companies';
import type { Company } from '@/types';

const ROOT = join(__dirname, '..', '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

describe('finding 1: dated SAFER evidence governs authority and out-of-service together', () => {
  // Production-shaped rows: stale stored out-of-service order and not-allowed census.
  const ROWS = [
    {
      id: 'a', slug: 'the-interstate-movers', name: 'Interstate Movers', usdot_number: '3701446',
      mc_number: '1295304', fmcsa_legal_name: 'CREDO ENTERPRISE LLC', entity_type: 'Carrier',
      fmcsa_last_checked: '2026-11-10T06:01:40.674+00:00', out_of_service: true, coverage: null,
      fmcsa_raw: {
        dotNumber: 3701446, legalName: 'CREDO ENTERPRISE LLC', dbaName: 'INTERSTATE MOVERS',
        allowedToOperate: 'N', oosDate: '2025-06-01', commonAuthorityStatus: 'A',
      },
    },
    {
      id: 'b', slug: 'nlj-logisitics-llc', name: 'Nlj Logisitics LLC', usdot_number: '3509254',
      mc_number: '1161008', fmcsa_legal_name: 'NLJ LOGISITICS LLC', entity_type: 'Carrier',
      fmcsa_last_checked: '2026-11-17T06:00:00+00:00', out_of_service: true, coverage: null,
      fmcsa_raw: { dotNumber: 3509254, legalName: 'NLJ LOGISITICS LLC', allowedToOperate: 'N', oosDate: '2025-06-01' },
    },
  ];

  it('both USDOTs: active, no out-of-service order, on profile, directory/Compare DTO and email', () => {
    for (const row of ROWS) {
      // The stored row says out of service; mapCompanyRow applies the governing evidence.
      assert.equal(row.out_of_service, true);
      const mapped = mapCompanyRow(row);
      assert.equal(mapped.saferHhgAuditUsdotStatus, 'ACTIVE');
      assert.equal(mapped.outOfService, false);
      assert.equal(mapped.usdotStatus, 'ACTIVE');

      const company = applyRegulatoryEvidenceToCompany(mapped);
      assert.equal(company.outOfService, false, row.usdot_number);
      assert.equal(company.usdotStatus, 'ACTIVE');
      assert.equal(company.authorityActive, true);
      assert.equal(company.interstateHhgAuthority, 'current');
      assert.equal(authorityLabel(company), 'Current authority recorded');
      assert.equal(hasConfirmedInterstateAuthority(company), true);

      const evidence = resolveRegulatoryEvidenceFromCompany(company);
      assert.equal(evidence.authorityStatusText, 'Household-goods carrier authority on SAFER');
      assert.doesNotMatch(evidence.authorityStatusText, /out-of-service/i);
      const coverage = resolveCompanyCoverageDisplay({
        coverage: coverageCopyForRegulatoryEvidence(company.coverage, evidence),
        role: evidence.role,
        interstateHhgAuthority: evidence.interstateHhgAuthority,
      }).description;
      assert.doesNotMatch(coverage, /out-of-service|inactive|not authorized|no active/i);

      // Directory cards, Compare and Quote Check read the public DTO (no fmcsaRaw, no audit status).
      const dto = stripPublicReputationScore(company) as Company;
      assert.equal(dto.fmcsaRaw, undefined);
      assert.equal(dto.saferHhgAuditUsdotStatus, undefined);
      assert.equal(dto.outOfService, false);
      assert.equal(dto.usdotStatus, 'ACTIVE');
      const fromDto = resolveRegulatoryEvidenceFromCompany(dto);
      assert.equal(fromDto.interstateHhgAuthority, 'current');
      assert.equal(fromDto.outOfService, false);
      // Mover-details email.
      assert.equal(resolveRegulatoryEvidence(company).outOfService, false);
    }
  });

  it('Ask: same answer from the raw row and the shared audit rule', () => {
    for (const row of ROWS) {
      const audit = saferHhgAuditForRow({
        usdot: row.usdot_number, fmcsaRaw: row.fmcsa_raw, name: row.name, fmcsaLegalName: row.fmcsa_legal_name,
      });
      const evidence = resolveRegulatoryEvidence({
        name: row.name, usdotNumber: row.usdot_number, fmcsaLegalName: row.fmcsa_legal_name,
        authorityActive: false, outOfService: true, fmcsaLastChecked: row.fmcsa_last_checked,
        fmcsaRaw: row.fmcsa_raw, saferHhgAuditCategory: audit?.category,
        saferHhgAuditOutOfService: audit?.outOfService, saferHhgAuditLookedUpAt: audit?.lookedUpAt,
        saferHhgAuditUsdotStatus: audit?.usdotStatus,
      });
      assert.equal(evidence.authorityActive, true, row.usdot_number);
      assert.equal(evidence.outOfService, false);
      assert.equal(evidence.usdotStatus, 'ACTIVE');
    }
    assert.match(read('lib/move-ask/execute.ts'), /saferHhgAuditUsdotStatus: audit\?\.usdotStatus/);
  });

  const audited = {
    name: 'Example Movers', usdotNumber: '123', fmcsaLastChecked: '2026-11-01T00:00:00Z',
    saferHhgAuditLookedUpAt: '2026-12-23T15:00:00-05:00', saferHhgAuditOutOfService: false,
    saferHhgAuditUsdotStatus: 'ACTIVE', outOfService: true, usdotStatus: 'OUT OF SERVICE',
  };

  it('a current out-of-service order is kept: audit order, newer census, or no ACTIVE report', () => {
    const order = resolveRegulatoryEvidence({
      ...audited, outOfService: false, saferHhgAuditCategory: 'not_authorized_or_oos',
      saferHhgAuditOutOfService: true, saferHhgAuditUsdotStatus: 'OUT-OF-SERVICE',
    });
    assert.equal(order.outOfService, true);
    assert.equal(order.usdotStatus, 'OUT OF SERVICE');
    assert.equal(order.authorityActive, false);

    const newerCensus = resolveRegulatoryEvidence({
      ...audited, fmcsaLastChecked: '2027-01-05T00:00:00Z', saferHhgAuditCategory: 'authorized_hhg_mover',
    });
    assert.equal(newerCensus.outOfService, true);
    assert.equal(newerCensus.authorityActive, false);

    const noStatus = resolveRegulatoryEvidence({
      ...audited, saferHhgAuditCategory: 'unknown_inactive_record', saferHhgAuditUsdotStatus: null,
    });
    assert.equal(noStatus.outOfService, true);
  });

  it('a reviewed SAFER snapshot keeps precedence over the audit', () => {
    const snapshot = resolveRegulatoryEvidence({
      ...audited, name: 'American Van Lines', usdotNumber: '614506', fmcsaLegalName: 'AMERICAN VAN LINES INC',
      saferHhgAuditCategory: 'authorized_hhg_mover',
    });
    assert.equal(snapshot.source, 'reviewed_safer_snapshot');
    assert.equal(snapshot.outOfService, true);
    assert.equal(snapshot.authorityStatusText, 'Out-of-service order reported');
  });

  it('clearing a superseded flag never manufactures authority', () => {
    const freight = resolveRegulatoryEvidence({ ...audited, saferHhgAuditCategory: 'general_freight_only' });
    assert.equal(freight.outOfService, false);
    assert.equal(freight.usdotStatus, 'ACTIVE');
    assert.notEqual(freight.authorityActive, true);
    assert.notEqual(freight.interstateHhgAuthority, 'current');
    const none = resolveRegulatoryEvidence({ ...audited, saferHhgAuditCategory: 'not_authorized_or_oos' });
    assert.equal(none.outOfService, false);
    assert.equal(none.authorityActive, false);
  });
});

describe('finding 2: county indexing keeps the released 164 cohort', () => {
  // The 25 counties preview #318 indexed beyond production (sitemap diff, 2026-12-30).
  const ADDED_ON_PREVIEW = [
    'arizona/maricopa', 'arizona/pima', 'arizona/pinal', 'arizona/yavapai',
    'indiana/allen', 'indiana/vanderburgh', 'new-mexico/sandoval', 'ohio/lake',
    'oregon/jackson', 'oregon/lane',
    'tennessee/anderson', 'tennessee/davidson', 'tennessee/hamblen', 'tennessee/hamilton',
    'tennessee/knox', 'tennessee/robertson', 'tennessee/rutherford', 'tennessee/shelby',
    'tennessee/sumner', 'tennessee/williamson', 'tennessee/wilson',
    'washington/franklin', 'washington/grant', 'washington/island', 'washington/skagit',
  ];

  it('the 25 stay batch-template research after the BBB wording was removed', () => {
    assert.equal(ADDED_ON_PREVIEW.length, 25);
    for (const key of ADDED_ON_PREVIEW) {
      const [state, county] = key.split('/');
      const tips = getRawCountyResearch(state, county)?.tips ?? [];
      assert.doesNotMatch(tips.join(' '), /\bBBB\b/, key);
      assert.equal(isBatchTemplateCountyResearch(state, county), true, key);
    }
  });

  it('the detector accepts the original and the corrected batch tip, nothing looser', () => {
    assert.deepEqual(BATCH_FMCSA_TIP_PREFIXES, [
      'Obtain multiple estimates and re-verify FMCSA authority, BBB rating, and current reviews',
      'Obtain multiple estimates and re-verify FMCSA authority and current reviews',
    ]);
  });

  it('page robots and the county sitemap use the same decision', () => {
    assert.match(read('lib/local-movers/county-page-seo.ts'), /publishedCountyEvaluation\(stateSlug, countySlug\)/);
    assert.match(read('app/sitemap-local/sitemap.ts'), /evaluatePublishedStateCounties/);
  });
});

describe('finding 3: unresolved auto-transport pages', () => {
  it('exactly four deferred slugs, none of them redirected', () => {
    assert.deepEqual([...UNRESOLVED_AUTO_TRANSPORT_SLUGS].sort(), [
      'mercury-auto-transport', 'nexus-auto-transport', 'roadrunner-auto-transport', 'uship',
    ]);
    for (const slug of UNRESOLVED_AUTO_TRANSPORT_SLUGS) {
      assert.equal(isUnresolvedAutoTransportSlug(slug), true, slug);
      assert.equal(isRedirectedAutoTransportSlug(slug), false, slug);
    }
    assert.equal(isUnresolvedAutoTransportSlug('UShip'), true);
    assert.equal(isUnresolvedAutoTransportSlug('montway-auto-transport'), false);
  });

  it('the eight USDOT redirects are unchanged', () => {
    assert.equal(AUTO_TRANSPORT_PROFILE_REDIRECTS.length, 8);
    assert.equal(autoTransportProfileRedirects().length, 8);
  });

  it('left out of the sitemap; the route answers 404 noindex before loading data', () => {
    assert.match(read('app/sitemap.ts'), /!isUnresolvedAutoTransportSlug\(company\.slug\)/);
    const page = read('app/(move)/auto-transport/[slug]/page.tsx');
    const guard = page.indexOf('if (isUnresolvedAutoTransportSlug(slug)) notFound();');
    const load = page.indexOf('const company = await getAutoTransportBySlugAsync(slug);', guard);
    assert.ok(guard > 0 && load > guard);
    assert.match(page, /isUnresolvedAutoTransportSlug\(slug\)\) \{\n\s+return \{ title: 'Company Not Found', robots: \{ index: false, follow: true \} \};/);
  });

  it('the directory shows the four without a profile link; other links are unchanged', () => {
    const client = read('components/directory/auto-transport-directory-client.tsx');
    const links = client.match(/href=\{autoTransportProfileHref\(/g) ?? [];
    const guards = client.match(/isUnresolvedAutoTransportSlug\((company|c)\.slug\) \?/g) ?? [];
    assert.equal(links.length, 4);
    assert.equal(guards.length, 4);
  });
});
