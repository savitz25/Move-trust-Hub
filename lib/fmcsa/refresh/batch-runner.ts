import { normalizeFmcsaUsdot, planSnapshotRaw } from '@/lib/fmcsa/complaint-evidence';
import { extractContactFromFmcsaRaw } from '@/lib/fmcsa/company-from-row';
import { mergeServicesWithEntityType } from '@/lib/fmcsa/derive-directory-services';
import {
  detectBatchFieldChanges,
  extractDisplayFieldsFromSnapshot,
} from '@/lib/fmcsa/refresh/batch-fields';
import { fetchFmcsaCarrierForCompany } from '@/lib/fmcsa/refresh/fetch-company';
import { computeFmcsaDataHash } from '@/lib/fmcsa/refresh/hash';
import { usdotIdentityError } from '@/lib/fmcsa/refresh/observation';
import type {
  BatchCompanyOutcome,
  BatchRefreshOptions,
  BatchRefreshResult,
  CompanyRefreshRow,
  RefreshFailureKind,
  ReviewHoldRecord,
} from '@/lib/fmcsa/refresh/types';
import {
  failedLookupPatch,
  isReviewHold,
  observedRegulatoryColumns,
  rawAfterObservation,
} from '@/lib/fmcsa/refresh/write-plan';
import { supportsEntityTypeColumn } from '@/lib/fmcsa/refresh/entity-type-column';
import { resolvePublicCompanyNameFromSources } from '@/lib/companies/public-display-name';
import { createAdminClient } from '@/lib/supabase/admin';
import { guardedCompanyFmcsaUpdate, type BuiltFmcsaPatch } from '@/lib/fmcsa/fmcsa-raw-write.mjs';
import { isSupabaseAdminConfigured } from '@/lib/supabase/config';
import type { ServiceType } from '@/types';

const COMPANY_SELECT =
  'id, slug, name, headquarters, usdot_number, mc_number, fmcsa_safety_rating, fmcsa_complaints, fmcsa_shipments, authority_active, out_of_service, complaints_last_12m, revocation_date, data_hash, fmcsa_last_checked, fmcsa_raw, services, reputation_score, overall_rating, review_count, bbb_rating, bbb_accredited, is_verified, years_in_business, updated_at';

async function countCompaniesWithUsdot(): Promise<number> {
  const supabase = createAdminClient();
  const { count, error } = await supabase
    .from('companies')
    .select('id', { count: 'exact', head: true })
    .not('usdot_number', 'is', null)
    .neq('usdot_number', '');

  if (error) throw new Error(`Count query failed: ${error.message}`);
  return count ?? 0;
}

async function selectBatchCompanies(
  offset: number,
  batch: number
): Promise<CompanyRefreshRow[]> {
  const supabase = createAdminClient();
  const end = Math.max(offset, offset + batch - 1);

  const { data, error } = await supabase
    .from('companies')
    .select(COMPANY_SELECT)
    .not('usdot_number', 'is', null)
    .neq('usdot_number', '')
    .order('fmcsa_last_checked', { ascending: true, nullsFirst: true })
    .order('slug', { ascending: true })
    .range(offset, end);

  if (error) throw new Error(`Company query failed: ${error.message}`);
  return (data ?? []) as CompanyRefreshRow[];
}

function buildFmcsaUpdatePayload(
  company: CompanyRefreshRow,
  snapshot: NonNullable<Awaited<ReturnType<typeof fetchFmcsaCarrierForCompany>>['snapshot']>,
  dataHash: string,
  includeEntityTypeColumn: boolean
): BuiltFmcsaPatch | null {
  if (!snapshot) return null;

  const display = extractDisplayFieldsFromSnapshot(snapshot);
  const existingServices = (company.services ?? []) as ServiceType[];
  const services = mergeServicesWithEntityType(
    existingServices,
    display.entityType
  );

  const companyDot = normalizeFmcsaUsdot(company.usdot_number);
  const rawPlan = planSnapshotRaw(company.fmcsa_raw, snapshot, {
    currentUsdot: companyDot,
    resultingUsdot: companyDot,
  });
  if (!rawPlan.writeRaw) return null;

  const at = new Date().toISOString();
  const nextMc = snapshot.mcNumber?.replace(/\D/g, '') || null;
  const contact = extractContactFromFmcsaRaw(snapshot.raw);
  const payload: Record<string, unknown> = {
    ...(includeEntityTypeColumn ? { entity_type: display.entityType } : {}),
    ...observedRegulatoryColumns(snapshot, {
      storedCarrierDropped: rawPlan.droppedStoredCarrier,
      dataHash,
      at,
    }),
    services,
    updated_at: at,
    ...(rawPlan.setComplaintColumns
      ? { fmcsa_complaints: rawPlan.complaintCount, complaints_last_12m: rawPlan.complaintCount }
      : {}),
  };

  const publicNames = resolvePublicCompanyNameFromSources({
    storedName: company.name,
    legalName: snapshot.legalName,
    dbaName: snapshot.dbaName,
    fmcsaRaw: snapshot.raw,
  });
  if (publicNames.shouldUpdateStoredName && publicNames.publicName) {
    payload.name = publicNames.publicName;
  }

  if (contact.physicalAddress) {
    payload.physical_address = contact.physicalAddress;
    if (!company.headquarters?.trim()) {
      payload.headquarters = contact.physicalAddress;
    }
  }
  if (contact.phone) {
    payload.phone = contact.phone;
  }

  if (nextMc) {
    payload.mc_number = nextMc;
  }

  // fmcsa_raw is written only by guardedCompanyFmcsaUpdate (carry-forward + compare-and-set).
  return {
    patch: payload,
    nextRaw: rawAfterObservation(rawPlan.raw, company.fmcsa_raw, snapshot, at),
    nextUsdot: companyDot,
    storedCarrierDropped: rawPlan.droppedStoredCarrier,
  };
}

async function persistFailure(
  supabase: ReturnType<typeof createAdminClient>,
  company: CompanyRefreshRow,
  kind: RefreshFailureKind
): Promise<string | null> {
  const at = new Date().toISOString();
  const write = await guardedCompanyFmcsaUpdate({
    client: supabase,
    companyId: company.id,
    initialRow: { ...company, fmcsa_raw: company.fmcsa_raw ?? null },
    buildPatch: (current) => failedLookupPatch(current, kind, at),
  });
  return write.ok ? null : write.error ?? write.status;
}

export async function runFmcsaBatchRefresh(
  options: BatchRefreshOptions
): Promise<BatchRefreshResult> {
  const started = Date.now();
  const batch = Math.max(1, options.batch);
  const offset = Math.max(0, options.offset);
  const dryRun = Boolean(options.dryRun);
  const outcomes: BatchCompanyOutcome[] = [];
  const errors: string[] = [];

  if (!isSupabaseAdminConfigured()) {
    return {
      batch,
      offset,
      dryRun,
      totalWithUsdot: 0,
      companiesSelected: 0,
      companiesProcessed: 0,
      companiesUpdated: 0,
      companiesUnchanged: 0,
      companiesFailed: 0,
      companiesHeld: 0,
      changesDetected: 0,
      errors: ['SUPABASE_SERVICE_ROLE_KEY not configured'],
      holds: [],
      durationMs: Date.now() - started,
      outcomes,
      nextOffset: offset + batch,
    };
  }

  if (!process.env.FMCSA_WEB_KEY?.trim()) {
    return {
      batch,
      offset,
      dryRun,
      totalWithUsdot: 0,
      companiesSelected: 0,
      companiesProcessed: 0,
      companiesUpdated: 0,
      companiesUnchanged: 0,
      companiesFailed: 0,
      companiesHeld: 0,
      changesDetected: 0,
      errors: ['FMCSA_WEB_KEY not configured'],
      holds: [],
      durationMs: Date.now() - started,
      outcomes,
      nextOffset: offset + batch,
    };
  }

  const supabase = createAdminClient();
  const includeEntityTypeColumn = await supportsEntityTypeColumn(supabase);
  const totalWithUsdot = await countCompaniesWithUsdot();
  const companies = await selectBatchCompanies(offset, batch);

  let processed = 0;
  let updated = 0;
  let unchanged = 0;
  let failed = 0;
  let held = 0;
  let changesDetected = 0;
  const holds: ReviewHoldRecord[] = [];

  /** Nothing usable came back. The company, its facts, and their dates stay as they are. */
  async function recordFailure(
    index: number,
    company: CompanyRefreshRow,
    kind: RefreshFailureKind,
    error: string,
    detail: Pick<BatchCompanyOutcome, 'lookupMethod' | 'nameMatch'> = {}
  ): Promise<void> {
    failed++;
    errors.push(`${company.slug}: ${error}`);
    const review = isReviewHold(kind);
    const hold: ReviewHoldRecord | undefined = review
      ? {
          id: company.id,
          slug: company.slug,
          name: company.name,
          usdot_number: company.usdot_number,
          mc_number: company.mc_number,
          headquarters: company.headquarters ?? null,
          reason: kind,
          detail: error,
        }
      : undefined;
    if (hold) {
      held++;
      holds.push(hold);
    }
    if (!dryRun) {
      const writeError = await persistFailure(supabase, company, kind);
      if (writeError) errors.push(`${company.slug}: DB update failed — ${writeError}`);
    }
    outcomes.push({
      ...detail,
      index,
      company,
      status: review ? (dryRun ? 'would_hold' : 'review_hold') : 'failed',
      hold,
      changes: [],
      error,
    });
  }

  for (let i = 0; i < companies.length; i++) {
    const company = companies[i]!;
    processed++;
    const dot = company.usdot_number?.replace(/\D/g, '');

    if (!dot) {
      await recordFailure(offset + i + 1, company, 'missing_usdot', 'missing USDOT');
      continue;
    }

    const fetchResult = await fetchFmcsaCarrierForCompany({
      usdot: dot,
      mcNumber: company.mc_number,
      companyName: company.name,
      headquarters: company.headquarters,
    });

    const nameMatchSummary = fetchResult.nameMatch
      ? {
          query: fetchResult.nameMatch.query,
          matchedLegalName: fetchResult.nameMatch.matchedLegalName,
          matchedDot: fetchResult.nameMatch.matchedDot,
          confidence: fetchResult.nameMatch.confidence,
        }
      : undefined;

    const detail = { lookupMethod: fetchResult.lookupMethod, nameMatch: nameMatchSummary };
    const snapshot = fetchResult.lookupMethod === 'skipped_existing' ? null : fetchResult.snapshot;
    if (!snapshot) {
      const error =
        fetchResult.skippedReason ?? fetchResult.error ?? `FMCSA lookup failed for DOT ${dot}`;
      await recordFailure(offset + i + 1, company, fetchResult.failureKind ?? 'source_error', error, detail);
      continue;
    }

    const identityError = usdotIdentityError(company.usdot_number, snapshot);
    if (identityError) {
      await recordFailure(offset + i + 1, company, 'identity_mismatch', identityError, detail);
      continue;
    }

    const dataHash = computeFmcsaDataHash(snapshot);
    const fieldChanges = detectBatchFieldChanges(company, snapshot);
    const displayFields = extractDisplayFieldsFromSnapshot(snapshot);
    changesDetected += fieldChanges.length;

    const updatePayload = buildFmcsaUpdatePayload(
      company,
      snapshot,
      dataHash,
      includeEntityTypeColumn
    );
    const hasMeaningfulChanges =
      fieldChanges.length > 0 ||
      company.data_hash !== dataHash;

    if (dryRun) {
      outcomes.push({
        index: offset + i + 1,
        company,
        status: 'dry_run',
        lookupMethod: fetchResult.lookupMethod,
        nameMatch: nameMatchSummary,
        changes: fieldChanges,
        displayFields,
      });
      if (hasMeaningfulChanges) updated++;
      else unchanged++;
      continue;
    }

    if (!updatePayload) {
      failed++;
      outcomes.push({
        index: offset + i + 1,
        company,
        status: 'failed',
        changes: [],
        error: 'Could not build update payload',
      });
      continue;
    }

    const write = await guardedCompanyFmcsaUpdate({
      client: supabase,
      companyId: company.id,
      initialRow: { ...company, fmcsa_raw: company.fmcsa_raw ?? null },
      buildPatch: (current) =>
        buildFmcsaUpdatePayload(current as CompanyRefreshRow, snapshot, dataHash, includeEntityTypeColumn),
    });

    if (!write.ok || write.status === 'skipped') {
      failed++;
      const error = `DB update failed — ${write.error ?? write.status}`;
      errors.push(`${company.slug}: ${error}`);
      outcomes.push({
        index: offset + i + 1,
        company,
        status: 'failed',
        changes: fieldChanges,
        error,
      });
      continue;
    }

    if (hasMeaningfulChanges) {
      updated++;
      outcomes.push({
        index: offset + i + 1,
        company,
        status: 'updated',
        lookupMethod: fetchResult.lookupMethod,
        nameMatch: nameMatchSummary,
        changes: fieldChanges,
        displayFields,
      });
    } else {
      unchanged++;
      outcomes.push({
        index: offset + i + 1,
        company,
        status: 'unchanged',
        lookupMethod: fetchResult.lookupMethod,
        nameMatch: nameMatchSummary,
        changes: [],
        displayFields,
      });
    }
  }

  if (!dryRun && updated > 0) {
    try {
      const { revalidatePath, revalidateTag } = await import('next/cache');
      const { COMPANIES_DIRECTORY_TAG } = await import('@/lib/directory/revalidate-company');
      revalidateTag(COMPANIES_DIRECTORY_TAG);
      revalidatePath('/companies', 'page');
      revalidatePath('/companies', 'layout');
      revalidatePath('/verify-dot', 'page');
      revalidatePath('/sitemap.xml');
    } catch {
      // CLI scripts run outside Next.js request context
    }
  }

  return {
    batch,
    offset,
    dryRun,
    totalWithUsdot,
    companiesSelected: companies.length,
    companiesProcessed: processed,
    companiesUpdated: updated,
    companiesUnchanged: unchanged,
    companiesFailed: failed,
    companiesHeld: held,
    changesDetected,
    errors,
    holds,
    durationMs: Date.now() - started,
    outcomes,
    nextOffset: offset + companies.length,
  };
}