import 'server-only';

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
import type { CompanyRefreshRow, RefreshFailureKind } from '@/lib/fmcsa/refresh/types';
import {
  failedLookupPatch,
  isCompleteObservation,
  isReviewHold,
  observedRegulatoryColumns,
  rawAfterObservation,
} from '@/lib/fmcsa/refresh/write-plan';
import { supportsEntityTypeColumn } from '@/lib/fmcsa/refresh/entity-type-column';
import { resolvePublicCompanyNameFromSources } from '@/lib/companies/public-display-name';
import { createAdminClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/config';
import { revalidatePublishedCompany } from '@/lib/directory/revalidate-company';
import { guardedCompanyFmcsaUpdate, type BuiltFmcsaPatch } from '@/lib/fmcsa/fmcsa-raw-write.mjs';
import type { ServiceType } from '@/types';

const COMPANY_SELECT =
  'id, slug, name, headquarters, usdot_number, mc_number, fmcsa_safety_rating, fmcsa_complaints, fmcsa_shipments, authority_active, out_of_service, complaints_last_12m, revocation_date, data_hash, fmcsa_last_checked, fmcsa_raw, services, reputation_score, overall_rating, review_count, bbb_rating, bbb_accredited, is_verified, years_in_business, updated_at';

/** Contact fields from FMCSA snapshot for storage on companies. */
export function contactFieldsFromSnapshot(
  snapshot: NonNullable<Awaited<ReturnType<typeof fetchFmcsaCarrierForCompany>>['snapshot']>
): { physical_address: string | null; phone: string | null } {
  const contact = extractContactFromFmcsaRaw(snapshot.raw);
  return {
    physical_address: contact.physicalAddress,
    phone: contact.phone,
  };
}

/**
 * Column patch for a refreshed company. fmcsa_raw is returned separately as nextRaw:
 * only guardedCompanyFmcsaUpdate writes it, carrying saved metadata forward.
 */
function buildFmcsaUpdatePayload(
  company: CompanyRefreshRow,
  snapshot: NonNullable<Awaited<ReturnType<typeof fetchFmcsaCarrierForCompany>>['snapshot']>,
  dataHash: string,
  includeEntityTypeColumn: boolean
): BuiltFmcsaPatch | null {
  const display = extractDisplayFieldsFromSnapshot(snapshot);
  const existingServices = (company.services ?? []) as ServiceType[];
  const services = mergeServicesWithEntityType(existingServices, display.entityType);
  const contact = contactFieldsFromSnapshot(snapshot);

  const companyDot = normalizeFmcsaUsdot(company.usdot_number);
  const rawPlan = planSnapshotRaw(company.fmcsa_raw, snapshot, {
    currentUsdot: companyDot,
    resultingUsdot: companyDot,
  });
  if (!rawPlan.writeRaw) return null;

  const at = new Date().toISOString();
  const nextMc = snapshot.mcNumber?.replace(/\D/g, '') || null;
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

  // Prefer DBA only when the stored name is still the legal entity (not curated).
  const publicNames = resolvePublicCompanyNameFromSources({
    storedName: company.name,
    legalName: snapshot.legalName,
    dbaName: snapshot.dbaName,
    fmcsaRaw: snapshot.raw,
  });
  if (publicNames.shouldUpdateStoredName && publicNames.publicName) {
    payload.name = publicNames.publicName;
  }

  // Prefer FMCSA street address / phone when present (do not clear existing if missing)
  if (contact.physical_address) {
    payload.physical_address = contact.physical_address;
    // Keep headquarters usable for city/state tools when it was empty
    if (!company.headquarters?.trim()) {
      payload.headquarters = contact.physical_address;
    }
  }
  if (contact.phone) {
    payload.phone = contact.phone;
  }

  if (nextMc) payload.mc_number = nextMc;

  // fmcsa_raw is written only by guardedCompanyFmcsaUpdate (carry-forward + compare-and-set).
  return {
    patch: payload,
    nextRaw: rawAfterObservation(rawPlan.raw, company.fmcsa_raw, snapshot, at),
    nextUsdot: companyDot,
    storedCarrierDropped: rawPlan.droppedStoredCarrier,
  };
}

async function recordFailure(
  supabase: ReturnType<typeof createAdminClient>,
  company: CompanyRefreshRow,
  kind: RefreshFailureKind,
  message: string
): Promise<SingleFmcsaRefreshResult> {
  const at = new Date().toISOString();
  const write = await guardedCompanyFmcsaUpdate({
    client: supabase,
    companyId: company.id,
    initialRow: { ...company, fmcsa_raw: company.fmcsa_raw ?? null },
    buildPatch: (current) => failedLookupPatch(current, kind, at),
  });
  if (!write.ok) return { success: false, error: write.error ?? write.status };
  return { success: false, error: message, ...(isReviewHold(kind) ? { heldForReview: true } : {}) };
}

export type SingleFmcsaRefreshResult = {
  success: boolean;
  error?: string;
  message?: string;
  fieldsUpdated?: number;
  /** Never set: a refresh does not delete companies. Kept for callers that still read it. */
  removed?: false;
  /** The company was kept, and a person should look at its USDOT. */
  heldForReview?: boolean;
};

/** Test seams. Production callers pass none of these. */
export type SingleFmcsaRefreshDeps = {
  supabase?: ReturnType<typeof createAdminClient>;
  fetchCarrier?: typeof fetchFmcsaCarrierForCompany;
  revalidate?: (slug: string) => void;
};

export async function refreshSingleCompanyFmcsa(
  companyId: string,
  _options?: { force?: boolean },
  deps?: SingleFmcsaRefreshDeps
): Promise<SingleFmcsaRefreshResult> {
  if (!deps?.supabase && !isSupabaseAdminConfigured()) {
    return { success: false, error: 'Database not configured' };
  }

  if (!deps?.fetchCarrier && !process.env.FMCSA_WEB_KEY?.trim()) {
    return { success: false, error: 'FMCSA_WEB_KEY not configured' };
  }

  const supabase = deps?.supabase ?? createAdminClient();
  const fetchCarrier = deps?.fetchCarrier ?? fetchFmcsaCarrierForCompany;
  const revalidate = deps?.revalidate ?? revalidatePublishedCompany;
  const { data: company, error: fetchError } = await supabase
    .from('companies')
    .select(COMPANY_SELECT)
    .eq('id', companyId)
    .maybeSingle();

  if (fetchError || !company) {
    return { success: false, error: 'Company not found' };
  }

  const row = company as CompanyRefreshRow;
  const dot = row.usdot_number?.replace(/\D/g, '');
  if (!dot) {
    return { success: false, error: 'Company has no USDOT number' };
  }

  const fetchResult = await fetchCarrier({
    usdot: dot,
    mcNumber: row.mc_number,
    companyName: row.name,
    headquarters: row.headquarters,
  });

  const snapshot = fetchResult.lookupMethod === 'skipped_existing' ? null : fetchResult.snapshot;
  if (!snapshot) {
    return recordFailure(
      supabase,
      row,
      fetchResult.failureKind ?? 'source_error',
      fetchResult.skippedReason ?? fetchResult.error ?? `FMCSA lookup failed for DOT ${dot}`
    );
  }

  const identityError = usdotIdentityError(row.usdot_number, snapshot);
  if (identityError) return recordFailure(supabase, row, 'identity_mismatch', identityError);

  const includeEntityTypeColumn = await supportsEntityTypeColumn(supabase);
  const dataHash = computeFmcsaDataHash(snapshot);
  const fieldChanges = detectBatchFieldChanges(row, snapshot);
  // Compare-and-set: lands only if the USDOT, updated_at and audit are still what was
  // read above; otherwise rereads, rebuilds and retries (lib/fmcsa/fmcsa-raw-write.mjs).
  const write = await guardedCompanyFmcsaUpdate({
    client: supabase,
    companyId,
    initialRow: { ...row, fmcsa_raw: row.fmcsa_raw ?? null },
    buildPatch: (current) =>
      buildFmcsaUpdatePayload(current as CompanyRefreshRow, snapshot, dataHash, includeEntityTypeColumn),
  });

  if (!write.ok || write.status === 'skipped') {
    return { success: false, error: write.error ?? `FMCSA write ${write.status}` };
  }

  revalidate(row.slug);

  const fieldsUpdated = Math.max(fieldChanges.length, 1);
  return {
    success: true,
    fieldsUpdated,
    message: !isCompleteObservation(snapshot)
      ? `FMCSA record saved, but authority or out-of-service evidence was incomplete (${(snapshot.evidenceGaps ?? []).join(', ') || 'not observed'}). The last-checked date was not changed.`
      : `DOT data refreshed — ${fieldsUpdated} field${fieldsUpdated === 1 ? '' : 's'} updated`,
  };
}