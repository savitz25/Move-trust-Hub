import 'server-only';

import { computeReputationScore } from '@/data/seed-companies';
import {
  normalizeFmcsaUsdot,
  planSnapshotRaw,
  recordCarrierLookupFailure,
  verifiedComplaintCount,
} from '@/lib/fmcsa/complaint-evidence';
import { extractContactFromFmcsaRaw } from '@/lib/fmcsa/company-from-row';
import { mergeServicesWithEntityType } from '@/lib/fmcsa/derive-directory-services';
import {
  detectBatchFieldChanges,
  extractDisplayFieldsFromSnapshot,
} from '@/lib/fmcsa/refresh/batch-fields';
import { fetchFmcsaCarrierForCompany } from '@/lib/fmcsa/refresh/fetch-company';
import { computeFmcsaDataHash } from '@/lib/fmcsa/refresh/hash';
import { INACTIVE_DOT_NO_MATCH_REASON } from '@/lib/fmcsa/refresh/inactive-dot';
import type { CompanyRefreshRow } from '@/lib/fmcsa/refresh/types';
import { supportsEntityTypeColumn } from '@/lib/fmcsa/refresh/entity-type-column';
import { resolvePublicCompanyNameFromSources } from '@/lib/companies/public-display-name';
import { createAdminClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/config';
import { revalidatePublishedCompany } from '@/lib/directory/revalidate-company';
import type { ServiceType } from '@/types';

const COMPANY_SELECT =
  'id, slug, name, headquarters, usdot_number, mc_number, fmcsa_safety_rating, fmcsa_complaints, fmcsa_shipments, authority_active, out_of_service, complaints_last_12m, revocation_date, data_hash, fmcsa_last_checked, fmcsa_raw, services, reputation_score, overall_rating, review_count, bbb_rating, bbb_accredited, is_verified, years_in_business';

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

function buildFmcsaUpdatePayload(
  company: CompanyRefreshRow,
  snapshot: NonNullable<Awaited<ReturnType<typeof fetchFmcsaCarrierForCompany>>['snapshot']>,
  dataHash: string,
  includeEntityTypeColumn: boolean
) {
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

  const reputationScore = computeReputationScore({
    overallRating: company.overall_rating ?? 0,
    reviewCount: company.review_count,
    fmcsaComplaints: rawPlan.droppedStoredCarrier
      ? verifiedComplaintCount(snapshot)
      : verifiedComplaintCount(snapshot) ?? company.fmcsa_complaints,
    fmcsaShipments: snapshot.shipments,
    bbbRating: (company.bbb_rating as 'A+') ?? 'NR',
    bbbAccredited: company.bbb_accredited,
    isVerified: company.is_verified,
    yearsInBusiness: company.years_in_business ?? 0,
  });

  const nextMc = snapshot.mcNumber?.replace(/\D/g, '') || null;
  const payload: Record<string, unknown> = {
    ...(includeEntityTypeColumn ? { entity_type: display.entityType } : {}),
    fmcsa_safety_rating: snapshot.safetyRating,
    fmcsa_shipments: snapshot.shipments,
    authority_active: snapshot.authorityActive,
    out_of_service: snapshot.outOfService,
    revocation_date: snapshot.revocationDate,
    data_hash: dataHash,
    fmcsa_last_checked: new Date().toISOString(),
    fmcsa_legal_name: snapshot.legalName ?? null,
    fmcsa_raw: rawPlan.raw,
    services,
    reputation_score: reputationScore,
    last_updated: new Date().toISOString().slice(0, 10),
    updated_at: new Date().toISOString(),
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

  return payload;
}

async function persistLookupFailure(
  supabase: ReturnType<typeof createAdminClient>,
  company: CompanyRefreshRow
): Promise<string | null> {
  const checkedAt = new Date().toISOString();
  const recorded = recordCarrierLookupFailure(company.fmcsa_raw, checkedAt, {
    currentUsdot: company.usdot_number,
    resultingUsdot: company.usdot_number,
  });
  const failurePatch: Record<string, unknown> = {
    fmcsa_last_checked: checkedAt,
    updated_at: checkedAt,
  };
  if (recorded.writeRaw) failurePatch.fmcsa_raw = recorded.raw;
  const { error } = await supabase
    .from('companies')
    .update(failurePatch as never)
    .eq('id', company.id);
  return error ? error.message : null;
}

export type SingleFmcsaRefreshResult = {
  success: boolean;
  error?: string;
  message?: string;
  fieldsUpdated?: number;
  removed?: boolean;
};

export async function refreshSingleCompanyFmcsa(
  companyId: string,
  options?: { force?: boolean }
): Promise<SingleFmcsaRefreshResult> {
  if (!isSupabaseAdminConfigured()) {
    return { success: false, error: 'Database not configured' };
  }

  if (!process.env.FMCSA_WEB_KEY?.trim()) {
    return { success: false, error: 'FMCSA_WEB_KEY not configured' };
  }

  const supabase = createAdminClient();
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

  const fetchResult = await fetchFmcsaCarrierForCompany({
    usdot: dot,
    mcNumber: row.mc_number,
    companyName: row.name,
    headquarters: row.headquarters,
    fmcsaLastChecked: row.fmcsa_last_checked,
    fmcsaRaw: row.fmcsa_raw ?? null,
    batchMode: !options?.force,
  });

  const snapshot = fetchResult.snapshot;
  if (fetchResult.lookupMethod === 'skipped_existing' || !snapshot) {
    if (fetchResult.removeCandidate) {
      const { error: deleteError } = await supabase.from('companies').delete().eq('id', companyId);
      if (deleteError) {
        return { success: false, error: `Remove failed: ${deleteError.message}` };
      }
      revalidatePublishedCompany(row.slug);
      return {
        success: true,
        removed: true,
        message: `Company removed — ${fetchResult.removalReason ?? INACTIVE_DOT_NO_MATCH_REASON}`,
      };
    }
    const failureError = await persistLookupFailure(supabase, row);
    if (failureError) {
      return { success: false, error: failureError };
    }
    return {
      success: false,
      error:
        fetchResult.skippedReason ??
        fetchResult.error ??
        `FMCSA lookup failed for DOT ${dot}`,
    };
  }

  const returnedDot = normalizeFmcsaUsdot(snapshot.dotNumber);
  const companyDot = normalizeFmcsaUsdot(row.usdot_number);
  if (returnedDot && companyDot && returnedDot !== companyDot) {
    const failureError = await persistLookupFailure(supabase, row);
    if (failureError) {
      return { success: false, error: failureError };
    }
    return {
      success: false,
      error: `FMCSA lookup returned USDOT ${returnedDot}, which does not match company USDOT ${companyDot}`,
    };
  }

  const includeEntityTypeColumn = await supportsEntityTypeColumn(supabase);
  const dataHash = computeFmcsaDataHash(snapshot);
  const fieldChanges = detectBatchFieldChanges(row, snapshot);
  const updatePayload = buildFmcsaUpdatePayload(row, snapshot, dataHash, includeEntityTypeColumn);

  if (!updatePayload) {
    return { success: false, error: 'Failed to build FMCSA update payload' };
  }

  const { error: updateError } = await supabase
    .from('companies')
    .update(updatePayload as never)
    .eq('id', companyId);

  if (updateError) {
    return { success: false, error: updateError.message };
  }

  revalidatePublishedCompany(row.slug);

  const fieldsUpdated = Math.max(fieldChanges.length, 1);
  return {
    success: true,
    fieldsUpdated,
    message: `DOT data refreshed — ${fieldsUpdated} field${fieldsUpdated === 1 ? '' : 's'} updated`,
  };
}