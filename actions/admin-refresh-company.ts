'use server';

import { assertAdminSession } from '@/lib/admin/auth';
import { mapAdminListItem } from '@/lib/admin/map-company-row';
import type { AdminRefreshResult } from '@/lib/admin/company-dashboard-types';
import { revalidatePublishedCompany } from '@/lib/directory/revalidate-company';
import { refreshSingleCompanyFmcsa } from '@/lib/fmcsa/refresh/single-company';
import { createAdminClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/config';
import { fetchGooglePlacesData } from '@/lib/verification/google-places';
import {
  GOOGLE_PLACES_INGESTION_DISABLED_REASON,
  isGooglePlacesIngestionEnabled,
} from '@/lib/verification/third-party-content';
import { BBB_INGESTION_DISABLED_MESSAGE } from '@/lib/verification/bbb-ingestion';
import { logger } from '@/lib/logging/logger';

async function fetchCompanyRow(companyId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from('companies')
    .select(
      'id, slug, name, headquarters, usdot_number, fmcsa_legal_name, google_data, public_scrape_data, bbb_rating, bbb_accredited, overall_rating, review_count, authority_active, out_of_service, reputation_score, last_updated, fmcsa_last_checked, bbb_last_checked'
    )
    .eq('id', companyId)
    .maybeSingle();

  if (error || !data) return null;
  return data as Record<string, unknown>;
}

export async function refreshCompanyFmcsaAction(
  companyId: string,
  options?: { force?: boolean }
): Promise<AdminRefreshResult> {
  try {
    await assertAdminSession();
  } catch {
    return { success: false, error: 'Unauthorized' };
  }

  const result = await refreshSingleCompanyFmcsa(companyId, options);
  if (!result.success) {
    return { success: false, error: result.error };
  }

  if (result.removed) {
    return { success: true, message: result.message, fieldsUpdated: 0 };
  }

  const row = await fetchCompanyRow(companyId);
  return {
    success: true,
    message: result.message,
    fieldsUpdated: result.fieldsUpdated,
    company: row ? mapAdminListItem(row) : undefined,
  };
}

export async function refreshCompanyGoogleAction(companyId: string): Promise<AdminRefreshResult> {
  try {
    await assertAdminSession();
  } catch {
    return { success: false, error: 'Unauthorized' };
  }

  if (!isSupabaseAdminConfigured()) {
    return { success: false, error: 'Database not configured' };
  }

  const row = await fetchCompanyRow(companyId);
  if (!row) return { success: false, error: 'Company not found' };

  if (!isGooglePlacesIngestionEnabled()) {
    return {
      success: true,
      fieldsUpdated: 0,
      message: GOOGLE_PLACES_INGESTION_DISABLED_REASON,
    };
  }

  const displayName = String(row.name ?? '').trim();
  const fmcsaLegal = String(row.fmcsa_legal_name ?? '').trim();
  const legalName = fmcsaLegal || displayName;
  const dbaName =
    displayName && fmcsaLegal && displayName !== fmcsaLegal ? displayName : null;
  const google = await fetchGooglePlacesData({
    legalName,
    dbaName,
    headquarters: String(row.headquarters ?? ''),
  });

  if (google.status === 'skipped') {
    return { success: false, error: 'GOOGLE_PLACES_API_KEY not configured' };
  }

  if (google.status === 'error') {
    return { success: false, error: google.error ?? 'Google Places request failed' };
  }

  const admin = createAdminClient();
  // Always write verification_sources.google (profile read path) + google_data when present.
  const { persistGoogleSnapshot } = await import(
    '@/lib/verification/persist-google-snapshot'
  );
  const persisted = await persistGoogleSnapshot(admin, companyId, google, {
    existingRow: row,
  });

  if (!persisted.ok) {
    logger.error('admin.refresh_google_failed', { companyId, error: persisted.error });
    return { success: false, error: persisted.error ?? 'Failed to save Google data' };
  }

  const fieldsUpdated = persisted.applied ? (google.rating != null ? 3 : 1) : 0;

  revalidatePublishedCompany(String(row.slug));
  const refreshed = await fetchCompanyRow(companyId);

  return {
    success: true,
    fieldsUpdated,
    message: persisted.review
      ? `Google listing was not attached (${persisted.review.reason})`
      : persisted.applied
        ? `Google data refreshed — ${google.review_count ?? 0} reviews (rating ${google.rating ?? '—'})`
        : `Kept existing Google snapshot (incoming status: ${google.status})`,
    company: refreshed ? mapAdminListItem(refreshed) : undefined,
  };
}

export async function refreshCompanyBbbAction(companyId: string): Promise<AdminRefreshResult> {
  try {
    await assertAdminSession();
  } catch {
    return { success: false, error: 'Unauthorized' };
  }

  const row = await fetchCompanyRow(companyId);
  return {
    success: true,
    fieldsUpdated: 0,
    message: BBB_INGESTION_DISABLED_MESSAGE,
    company: row ? mapAdminListItem(row) : undefined,
  };
}

export async function refreshCompanyAllDataAction(
  companyId: string,
  options?: { forceFmcsa?: boolean }
): Promise<AdminRefreshResult> {
  const fmcsa = await refreshCompanyFmcsaAction(companyId, { force: options?.forceFmcsa });
  if (!fmcsa.success && fmcsa.error && !fmcsa.message?.includes('fresh')) {
    return fmcsa;
  }

  const google = await refreshCompanyGoogleAction(companyId);
  const bbb = await refreshCompanyBbbAction(companyId);

  const errors = [google.error, bbb.error].filter(Boolean);
  const refreshed = await fetchCompanyRow(companyId);

  return {
    success: errors.length < 2,
    message: `Refresh complete — FMCSA: ${fmcsa.message ?? 'ok'}, Google: ${google.message ?? google.error ?? 'ok'}, BBB: ${bbb.message ?? bbb.error ?? 'ok'}`,
    fieldsUpdated: (fmcsa.fieldsUpdated ?? 0) + (google.fieldsUpdated ?? 0) + (bbb.fieldsUpdated ?? 0),
    company: refreshed ? mapAdminListItem(refreshed) : undefined,
    error: errors.length ? errors.join('; ') : undefined,
  };
}