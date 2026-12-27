/**
 * Precise directory corrections — JK Moving DOT fix + inactive company removals.
 *
 * Dry run:
 *   npx tsx --require ./scripts/stub-server-only.cjs scripts/directory-corrections.ts --dry-run
 *
 * Live:
 *   npx tsx --require ./scripts/stub-server-only.cjs scripts/directory-corrections.ts --confirm
 */
import { mkdirSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { pathToFileURL } from 'url';
import { computeReputationScore } from '@/data/seed-companies';
import { mergeServicesWithEntityType } from '@/lib/fmcsa/derive-directory-services';
import {
  detectBatchFieldChanges,
  extractDisplayFieldsFromSnapshot,
} from '@/lib/fmcsa/refresh/batch-fields';
import { fetchFmcsaCarrierSnapshot } from '@/lib/fmcsa/refresh/fetch-carrier-core';
import {
  normalizeFmcsaUsdot,
  planSnapshotRaw,
  verifiedComplaintCount,
} from '@/lib/fmcsa/complaint-evidence';
import { computeFmcsaDataHash } from '@/lib/fmcsa/refresh/hash';
import type { CompanyRefreshRow, FmcsaCarrierSnapshot } from '@/lib/fmcsa/refresh/types';
import { buildVerificationSourcesFromOnboarding } from '@/lib/suggestions/build-verification-sources';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadEnvLocal } from '../lib/verification/load-env-local';
import { guardedCompanyFmcsaUpdate } from '../lib/fmcsa/fmcsa-raw-write.mjs';

loadEnvLocal();

const JK_SLUG = 'jk-moving-services';
const JK_NEW_DOT = '1065394';

const REMOVAL_TARGETS = [
  { id: 'pensey', slug: 'pensey-moving', name: 'Pensey Moving & Storage' },
  { id: 'safeway', slug: 'safeway-moving', name: 'Safeway Moving' },
  { id: 'royal', slug: 'royal-moving', name: 'Royal Moving & Storage' },
  { id: 'atx-movers-llc', slug: 'atx-movers-llc', name: 'ATX MOVERS LLC' },
] as const;

const COMPANY_SELECT =
  'id, slug, name, headquarters, usdot_number, mc_number, fmcsa_safety_rating, fmcsa_complaints, fmcsa_shipments, authority_active, out_of_service, complaints_last_12m, revocation_date, data_hash, fmcsa_last_checked, fmcsa_raw, services, reputation_score, overall_rating, review_count, bbb_rating, bbb_accredited, is_verified, years_in_business, verification_sources, updated_at';

type ChangeLog = {
  executedAt: string;
  dryRun: boolean;
  jkMoving: Record<string, unknown>;
  removals: Array<Record<string, unknown>>;
  verification: Record<string, unknown>;
};

function parseArgs(argv: string[]) {
  return {
    dryRun: argv.includes('--dry-run') || !argv.includes('--confirm'),
    confirm: argv.includes('--confirm'),
  };
}

async function countRelatedData(admin: ReturnType<typeof createAdminClient>, companyId: string) {
  const tables = ['reviews', 'fmcsa_change_log', 'bbb_change_log', 'company_suggestions'] as const;
  const counts: Record<string, number> = {};

  for (const table of tables) {
    const { count, error } = await admin
      .from(table)
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId);
    counts[table] = error ? -1 : (count ?? 0);
  }

  return counts;
}

/** JK Moving's company USDOT changes. Previous-carrier raw, cargo, audit, and complaint columns are not carried over. */
export function buildJkMovingFmcsaUpdate(
  company: CompanyRefreshRow,
  snapshot: FmcsaCarrierSnapshot,
  checkedAt: string
): Record<string, unknown> {
  const oldDot = normalizeFmcsaUsdot(company.usdot_number);
  const rawPlan = planSnapshotRaw(company.fmcsa_raw, snapshot, {
    currentUsdot: oldDot,
    resultingUsdot: JK_NEW_DOT,
  });
  if (!rawPlan.writeRaw) {
    throw new Error(`FMCSA record does not match USDOT ${JK_NEW_DOT}`);
  }

  const displayFields = extractDisplayFieldsFromSnapshot(snapshot);
  const existingServices = (company.services ?? []) as import('@/types').ServiceType[];
  const services = mergeServicesWithEntityType(existingServices, displayFields.entityType);
  const nextMc = snapshot.mcNumber?.replace(/\D/g, '') || company.mc_number;
  const verificationSources = buildVerificationSourcesFromOnboarding({
    fmcsaSnapshot: snapshot,
    fmcsaRaw: rawPlan.raw,
    google: null,
    publicScrape: null,
  });
  const reputationScore = computeReputationScore({
    overallRating: company.overall_rating ?? 0,
    reviewCount: company.review_count,
    fmcsaComplaints: rawPlan.droppedStoredCarrier
      ? verifiedComplaintCount(snapshot)
      : verifiedComplaintCount(snapshot) ?? company.fmcsa_complaints,
    fmcsaShipments: snapshot.shipments,
    bbbRating: (company.bbb_rating as 'NR') ?? 'NR',
    bbbAccredited: company.bbb_accredited,
    isVerified: company.is_verified,
    yearsInBusiness: company.years_in_business ?? 0,
  });

  return {
    usdot_number: JK_NEW_DOT,
    mc_number: nextMc,
    fmcsa_safety_rating: snapshot.safetyRating,
    ...(rawPlan.setComplaintColumns
      ? { fmcsa_complaints: rawPlan.complaintCount, complaints_last_12m: rawPlan.complaintCount }
      : {}),
    fmcsa_shipments: snapshot.shipments,
    authority_active: snapshot.authorityActive,
    out_of_service: snapshot.outOfService,
    revocation_date: snapshot.revocationDate,
    data_hash: computeFmcsaDataHash(snapshot),
    fmcsa_last_checked: checkedAt,
    fmcsa_legal_name: snapshot.legalName ?? null,
    fmcsa_raw: rawPlan.raw,
    services,
    reputation_score: reputationScore,
    verification_sources: verificationSources,
    verification_last_synced_at: checkedAt,
    last_updated: checkedAt,
    updated_at: checkedAt,
  };
}

async function refreshJkMovingFmcsa(
  admin: ReturnType<typeof createAdminClient>,
  company: CompanyRefreshRow,
  dryRun: boolean
) {
  const oldDot = company.usdot_number?.replace(/\D/g, '') ?? '';
  const snapshot = await fetchFmcsaCarrierSnapshot(JK_NEW_DOT, company.mc_number);

  if (!snapshot?.legalName) {
    throw new Error(`FMCSA lookup failed for DOT ${JK_NEW_DOT}`);
  }

  const checkedAt = new Date().toISOString();
  buildJkMovingFmcsaUpdate(company, snapshot, checkedAt); // throws on a USDOT mismatch, dry run included
  const fieldChanges = detectBatchFieldChanges(company, snapshot);
  const displayFields = extractDisplayFieldsFromSnapshot(snapshot);

  if (!dryRun) {
    // USDOT changes here, so the shared writer drops any _safer_hhg_audit for the old DOT.
    const write = await guardedCompanyFmcsaUpdate({
      client: admin,
      companyId: company.id,
      initialRow: { ...company, fmcsa_raw: company.fmcsa_raw ?? null },
      buildPatch: (current) => {
        const { fmcsa_raw: nextRaw, ...patch } = buildJkMovingFmcsaUpdate(
          current as CompanyRefreshRow,
          snapshot,
          checkedAt
        );
        return { patch, nextRaw, nextUsdot: JK_NEW_DOT };
      },
    });
    if (!write.ok) throw new Error(`JK Moving update failed: ${write.error ?? write.status}`);
  }

  return {
    slug: company.slug,
    oldDot,
    newDot: JK_NEW_DOT,
    legalName: snapshot.legalName,
    fieldChanges,
    displayFields,
    dryRun,
  };
}

async function removeCompanies(
  admin: ReturnType<typeof createAdminClient>,
  dryRun: boolean
) {
  const results: Array<Record<string, unknown>> = [];

  for (const target of REMOVAL_TARGETS) {
    const { data: row, error: fetchError } = await admin
      .from('companies')
      .select('id, slug, name, usdot_number, mc_number, headquarters')
      .eq('id', target.id)
      .maybeSingle();

    if (fetchError) throw new Error(`Fetch ${target.id}: ${fetchError.message}`);

    if (!row) {
      results.push({ ...target, status: 'not_found' });
      continue;
    }

    const related = await countRelatedData(admin, target.id);

    if (!dryRun) {
      const { error: deleteError } = await admin.from('companies').delete().eq('id', target.id);
      if (deleteError) throw new Error(`Delete ${target.id}: ${deleteError.message}`);
    }

    results.push({
      ...target,
      usdot_number: row.usdot_number,
      mc_number: row.mc_number,
      headquarters: row.headquarters,
      relatedCounts: related,
      status: dryRun ? 'would_delete' : 'deleted',
    });
  }

  return results;
}

async function verifyClean(admin: ReturnType<typeof createAdminClient>) {
  const slugs = [...REMOVAL_TARGETS.map((t) => t.slug), JK_SLUG];
  const checks: Record<string, unknown> = {};

  for (const slug of slugs) {
    const { data } = await admin.from('companies').select('id, slug, usdot_number').eq('slug', slug).maybeSingle();
    checks[slug] = data ?? null;
  }

  const orphanReviews: Record<string, number> = {};
  for (const target of REMOVAL_TARGETS) {
    const { count } = await admin
      .from('reviews')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', target.id);
    orphanReviews[target.id] = count ?? 0;
  }

  return { companies: checks, orphanReviews };
}

async function tryRevalidate(slugs: string[]) {
  try {
    const { revalidatePublishedCompany } = await import('@/lib/directory/revalidate-company');
    const { revalidateDestinationPaths } = await import('@/lib/suggestions/revalidate-destination');
    const { revalidatePath } = await import('next/cache');

    revalidatePublishedCompany(JK_SLUG);
    revalidateDestinationPaths('Sterling, VA');

    for (const target of REMOVAL_TARGETS) {
      revalidatePublishedCompany(target.slug);
    }

    revalidatePath('/companies', 'page');
    revalidatePath('/companies', 'layout');
    revalidatePath('/sitemap.xml');

    return { revalidated: slugs, note: 'cache tags and paths invalidated' };
  } catch {
    return {
      revalidated: false,
      note: 'Next.js cache revalidation skipped (run from app server or wait for deploy / 60s TTL)',
    };
  }
}

async function main() {
  const { dryRun } = parseArgs(process.argv.slice(2));
  const admin = createAdminClient();

  if (!process.env.FMCSA_WEB_KEY?.trim()) {
    throw new Error('FMCSA_WEB_KEY not configured');
  }

  const { data: jkBefore, error: jkErr } = await admin
    .from('companies')
    .select(COMPANY_SELECT)
    .eq('slug', JK_SLUG)
    .single();

  if (jkErr || !jkBefore) {
    throw new Error(`JK Moving not found: ${jkErr?.message ?? JK_SLUG}`);
  }

  console.log('=== Directory Corrections ===');
  console.log(`Mode: ${dryRun ? 'DRY RUN' : 'LIVE'}\n`);

  console.log('1) JK Moving Services — update DOT and refresh FMCSA');
  console.log(`   Current DOT: ${jkBefore.usdot_number} → ${JK_NEW_DOT}`);

  const jkResult = await refreshJkMovingFmcsa(admin, jkBefore as CompanyRefreshRow, dryRun);
  console.log(`   FMCSA legal name: ${jkResult.legalName}`);
  console.log(`   entity_type: ${jkResult.displayFields.entityType}`);
  console.log(`   usdot_status: ${jkResult.displayFields.usdotStatus}`);
  console.log(`   power_units: ${jkResult.displayFields.powerUnits}`);
  console.log(`   authority_status: ${jkResult.displayFields.authorityStatus}`);
  console.log(`   safety_rating: ${jkResult.displayFields.safetyRating}`);
  if (jkResult.fieldChanges.length) {
    console.log('   Field changes:');
    for (const c of jkResult.fieldChanges) {
      console.log(`     - ${c.field}: ${c.oldValue ?? '(none)'} → ${c.newValue ?? '(none)'}`);
    }
  }

  console.log('\n2) Remove inactive / invalid companies');
  const removalResults = await removeCompanies(admin, dryRun);
  for (const r of removalResults) {
    console.log(
      `   ${r.status}: ${r.name} (${r.slug}) — related: ${JSON.stringify(r.relatedCounts ?? {})}`
    );
  }

  let verification: Record<string, unknown> = { skipped: dryRun };
  let revalidation: Record<string, unknown> = { skipped: dryRun };

  if (!dryRun) {
    verification = await verifyClean(admin);
    revalidation = await tryRevalidate([JK_SLUG, ...REMOVAL_TARGETS.map((t) => t.slug)]);
  }

  const changeLog: ChangeLog = {
    executedAt: new Date().toISOString(),
    dryRun,
    jkMoving: {
      before: {
        usdot_number: jkBefore.usdot_number,
        mc_number: jkBefore.mc_number,
        authority_active: jkBefore.authority_active,
        fmcsa_safety_rating: jkBefore.fmcsa_safety_rating,
      },
      after: jkResult,
    },
    removals: removalResults,
    verification,
    revalidation,
  };

  const outDir = resolve(process.cwd(), 'scripts/output');
  mkdirSync(outDir, { recursive: true });
  const logPath = resolve(
    outDir,
    `directory-corrections-${dryRun ? 'dry-run-' : ''}${new Date().toISOString().slice(0, 10)}.json`
  );
  writeFileSync(logPath, JSON.stringify(changeLog, null, 2), 'utf8');

  console.log(`\nChange log: ${logPath}`);

  if (dryRun) {
    console.log('\nDry run complete. Re-run with --confirm to apply.');
    return;
  }

  console.log('\n3) Post-change verification');
  console.log(JSON.stringify(verification, null, 2));
  console.log('\nDone. Directory corrections applied.');
}

const invokedDirectly =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (invokedDirectly) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}