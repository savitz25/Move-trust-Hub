import 'server-only';

import {
  REPUTATION_SYNC_COOLDOWN_DAYS,
  REPUTATION_AUTO_QUARTERLY_DAYS,
} from '@/lib/portal/messaging';
import { ensurePortalProfile } from '@/lib/portal/ownership';
import { portalAdmin } from '@/lib/portal/db';
import type { ReputationSyncSummary } from '@/lib/portal/types';
import { revalidatePublishedCompany } from '@/lib/directory/revalidate-company';
import { refreshSingleCompanyFmcsa } from '@/lib/fmcsa/refresh/single-company';
import { fetchGooglePlacesData } from '@/lib/verification/google-places';
import { BBB_INGESTION_DISABLED_MESSAGE } from '@/lib/verification/bbb-ingestion';

function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return (Date.now() - t) / (1000 * 60 * 60 * 24);
}

export function getSyncCooldownState(lastSyncAt: string | null | undefined): {
  canSync: boolean;
  daysRemaining: number;
  lastSyncAt: string | null;
  nextSyncAt: string | null;
} {
  const days = daysSince(lastSyncAt);
  if (days == null) {
    return { canSync: true, daysRemaining: 0, lastSyncAt: null, nextSyncAt: null };
  }
  if (days >= REPUTATION_SYNC_COOLDOWN_DAYS) {
    return {
      canSync: true,
      daysRemaining: 0,
      lastSyncAt: lastSyncAt ?? null,
      nextSyncAt: null,
    };
  }
  const remaining = Math.ceil(REPUTATION_SYNC_COOLDOWN_DAYS - days);
  const next = new Date(
    new Date(lastSyncAt!).getTime() + REPUTATION_SYNC_COOLDOWN_DAYS * 24 * 60 * 60 * 1000
  );
  return {
    canSync: false,
    daysRemaining: remaining,
    lastSyncAt: lastSyncAt ?? null,
    nextSyncAt: next.toISOString(),
  };
}

export function needsQuarterlyAutoRefresh(lastSyncAt: string | null | undefined): boolean {
  const days = daysSince(lastSyncAt);
  if (days == null) return true;
  return days >= REPUTATION_AUTO_QUARTERLY_DAYS;
}

export type ReputationSyncResult =
  | { success: true; summary: ReputationSyncSummary; message: string }
  | { success: false; error: string; daysRemaining?: number };

/**
 * Owner-initiated reputation sync (Google + FMCSA). BBB ingestion is disabled.
 * Does not change ranking algorithm or allow score edits — only refreshes public source data.
 */
export async function syncCompanyReputation(params: {
  companyId: string;
  companySlug: string;
  force?: boolean;
}): Promise<ReputationSyncResult> {
  const profile = await ensurePortalProfile(params.companyId, params.companySlug);
  const cooldown = getSyncCooldownState(profile.last_reputation_sync_at);

  if (!params.force && !cooldown.canSync) {
    return {
      success: false,
      error: `Reputation data can be refreshed once every ${REPUTATION_SYNC_COOLDOWN_DAYS} days.`,
      daysRemaining: cooldown.daysRemaining,
    };
  }

  const admin = portalAdmin();
  const { data: row, error: fetchErr } = await admin
    .from('companies')
    .select(
      'id, slug, name, headquarters, usdot_number, google_data, public_scrape_data, overall_rating, review_count'
    )
    .eq('id', params.companyId)
    .maybeSingle();

  if (fetchErr || !row) {
    return { success: false, error: 'Company not found' };
  }

  const summary: ReputationSyncSummary = {
    syncedAt: new Date().toISOString(),
  };

  // FMCSA
  try {
    const fmcsa = await refreshSingleCompanyFmcsa(params.companyId, { force: true });
    summary.fmcsa = {
      ok: fmcsa.success,
      message: fmcsa.message ?? fmcsa.error,
      fieldsUpdated: fmcsa.fieldsUpdated,
    };
  } catch (err) {
    summary.fmcsa = {
      ok: false,
      message: err instanceof Error ? err.message : 'FMCSA refresh failed',
    };
  }

  // Google
  try {
    const google = await fetchGooglePlacesData({
      legalName: String(row.name),
      headquarters: String(row.headquarters ?? ''),
    });
    if (google.status === 'ok') {
      const updates: Record<string, unknown> = {
        google_data: google,
        last_updated: new Date().toISOString().slice(0, 10),
        updated_at: new Date().toISOString(),
      };
      let fieldsUpdated = 1;
      if (google.rating != null && google.rating > 0) {
        updates.overall_rating = google.rating;
        if (google.review_count != null) updates.review_count = google.review_count;
        fieldsUpdated = 3;
      }
      await admin.from('companies').update(updates).eq('id', params.companyId);
      summary.google = {
        ok: true,
        message: `${google.review_count ?? 0} Google reviews`,
        fieldsUpdated,
      };
    } else {
      summary.google = {
        ok: false,
        message:
          google.status === 'skipped'
            ? 'Google Places not configured'
            : google.error ?? 'Google refresh failed',
      };
    }
  } catch (err) {
    summary.google = {
      ok: false,
      message: err instanceof Error ? err.message : 'Google refresh failed',
    };
  }

  summary.bbb = {
    ok: true,
    message: BBB_INGESTION_DISABLED_MESSAGE,
    fieldsUpdated: 0,
  };

  await admin
    .from('company_portal_profiles')
    .update({
      last_reputation_sync_at: summary.syncedAt,
      last_reputation_sync_summary: summary,
    })
    .eq('company_id', params.companyId);

  revalidatePublishedCompany(String(row.slug));

  const parts = [
    summary.fmcsa?.ok ? 'FMCSA' : null,
    summary.google?.ok ? 'Google' : null,
  ].filter(Boolean);

  return {
    success: true,
    summary,
    message:
      parts.length > 0
        ? `Synced ${parts.join(', ')}. Rankings are never for sale — only public data was refreshed.`
        : 'Sync finished. Some sources may be temporarily unavailable.',
  };
}
