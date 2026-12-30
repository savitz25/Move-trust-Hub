import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  parseVerificationSources,
  type VerificationSources,
} from '@/lib/verification/backfill-helpers';
import {
  normalizeFmcsaUsdot,
  planFmcsaRawWrite,
  readFmcsaComplaintEvidence,
  usdotOnFmcsaRaw,
} from '@/lib/fmcsa/complaint-evidence';
import { toJsonbColumn } from '@/lib/suggestions/jsonb-payload';
import { logger } from '@/lib/logging/logger';
import type { Database } from '@/types/supabase';
import type { Json } from '@/types/supabase';
import type { GooglePlacesData, PublicScrapeData } from '@/lib/verification/types';
import {
  guardedCompanyFmcsaUpdate,
  isPlainJsonObject,
  withoutPreservedFmcsaRawKeys,
} from '@/lib/fmcsa/fmcsa-raw-write.mjs';

export type PublishedEnrichmentInput = {
  googleData: GooglePlacesData | null;
  publicScrape: PublicScrapeData | null;
  verificationSources: VerificationSources;
  overallRating: number;
  reviewCount: number;
  bbbRating: string;
  bbbAccredited: boolean;
  reputationScore: number;
  coverage: string;
  fmcsaRaw: Json | null;
  fmcsaLastChecked: string | null;
  fmcsaLegalName: string | null;
  fmcsaSafetyRating: string;
  authorityActive: boolean | null;
  outOfService: boolean;
  complaintsLast12m: number;
  revocationDate: string | null;
  dataHash: string | null;
};

export type EnrichmentCopyLog = {
  companyKey: string;
  copied: {
    google_data: boolean;
    public_scrape_data: boolean;
    verification_sources: boolean;
    fmcsa_raw: boolean;
    overall_rating: boolean;
    review_count: boolean;
    bbb_rating: boolean;
  };
  googleRating: number | null;
  googleReviewCount: number | null;
  bbbRating: string | null;
  patchAttempts: string[];
  storageMode: 'verification_sources' | 'legacy_columns' | 'ratings_only' | 'failed';
  error?: string;
};

function isMissingColumnError(message?: string | null, code?: string): boolean {
  if (code === 'PGRST204') return true;
  if (!message) return false;
  const lower = message.toLowerCase();
  return lower.includes('schema cache') || (lower.includes('column') && lower.includes('does not exist'));
}

function stripKeys<T extends Record<string, unknown>>(row: T, keys: string[]): T {
  const next = { ...row };
  for (const key of keys) delete next[key];
  return next;
}

function withoutThirdPartySources(sources: VerificationSources): VerificationSources {
  const next = { ...sources };
  delete next.google;
  delete next.public_scrape;
  return next;
}

function buildMergedSources(input: PublishedEnrichmentInput): VerificationSources {
  return withoutThirdPartySources(input.verificationSources);
}

/**
 * FMCSA columns for one write, planned against the stored row.
 * No new FMCSA data means no carrier object, or no check time (nothing was looked up):
 * publishing or approving then leaves every stored FMCSA column alone. A carrier for a
 * different USDOT never gets here (conflictingFmcsaUsdot).
 */
function planPublishedFmcsa(
  storedRow: { usdot_number?: unknown; fmcsa_raw?: unknown },
  input: PublishedEnrichmentInput
): { columns: Record<string, unknown>; raw: Record<string, unknown>; droppedStoredCarrier: boolean } | null {
  if (!hasNewFmcsaData(input)) return null;
  const usdot = typeof storedRow.usdot_number === 'string' ? storedRow.usdot_number : null;
  const plan = planFmcsaRawWrite(
    storedRow.fmcsa_raw,
    input.fmcsaRaw,
    readFmcsaComplaintEvidence(input.fmcsaRaw),
    { currentUsdot: usdot, resultingUsdot: usdot }
  );
  if (!plan.writeRaw || !plan.raw) return null;
  return {
    raw: plan.raw,
    droppedStoredCarrier: plan.droppedStoredCarrier,
    columns: {
      fmcsa_last_checked: input.fmcsaLastChecked,
      fmcsa_legal_name: input.fmcsaLegalName,
      fmcsa_safety_rating: input.fmcsaSafetyRating,
      authority_active: input.authorityActive,
      out_of_service: input.outOfService,
      complaints_last_12m: plan.droppedStoredCarrier ? plan.complaintCount : input.complaintsLast12m,
      ...(plan.setComplaintColumns ? { fmcsa_complaints: plan.complaintCount } : {}),
      revocation_date: input.revocationDate,
      data_hash: input.dataHash,
    },
  };
}

/**
 * USDOT named by the incoming FMCSA data when it is not the company's own, else null.
 * The FMCSA source entry is checked too: approve.ts passes a null raw record when a lookup
 * returned another carrier, and that carrier's USDOT is then only in the source entry.
 */
function conflictingFmcsaUsdot(companyUsdot: unknown, input: PublishedEnrichmentInput): string | null {
  const own = normalizeFmcsaUsdot(companyUsdot);
  if (!own) return null;
  const source = input.verificationSources.fmcsa as { dot_number?: unknown; raw?: unknown } | undefined;
  const named = [
    usdotOnFmcsaRaw(input.fmcsaRaw),
    normalizeFmcsaUsdot(source?.dot_number),
    usdotOnFmcsaRaw(source?.raw),
  ];
  return named.find((usdot) => usdot !== null && usdot !== own) ?? null;
}

function hasNewFmcsaData(input: PublishedEnrichmentInput): boolean {
  if (!input.fmcsaLastChecked) return false;
  const carrier = withoutPreservedFmcsaRawKeys(input.fmcsaRaw);
  return isPlainJsonObject(carrier) && Object.keys(carrier).length > 0;
}

/**
 * Explicitly copy suggestion enrichment onto a published company row.
 * Uses verification_sources when legacy google_data/public_scrape_data columns are absent.
 */
export async function applyPublishedEnrichment(
  admin: SupabaseClient<Database>,
  companyKey: string,
  input: PublishedEnrichmentInput
): Promise<EnrichmentCopyLog> {
  const log: EnrichmentCopyLog = {
    companyKey,
    copied: {
      google_data: false,
      public_scrape_data: false,
      verification_sources: false,
      fmcsa_raw: false,
      overall_rating: false,
      review_count: false,
      bbb_rating: false,
    },
    googleRating: input.googleData?.rating ?? null,
    googleReviewCount: input.googleData?.review_count ?? null,
    bbbRating: input.publicScrape?.bbb_rating ?? input.bbbRating ?? null,
    patchAttempts: [],
    storageMode: 'failed',
  };

  const { data: existingRow, error: readError } = await admin
    .from('companies')
    .select('*')
    .or(`id.eq.${companyKey},slug.eq.${companyKey}`)
    .maybeSingle();

  if (readError) {
    log.error = `Could not read company ${companyKey}: ${readError.message}`;
    logger.error('approve.enrichment_read_failed', {
      companyKey,
      message: readError.message,
    });
    return log;
  }

  if (!existingRow) {
    log.error = `No company found for ${companyKey}`;
    logger.error('approve.enrichment_company_missing', { companyKey });
    return log;
  }

  // Ratings, coverage and sources came with that carrier, so nothing is written, fallbacks included.
  const otherUsdot = conflictingFmcsaUsdot((existingRow as Record<string, unknown>).usdot_number, input);
  if (otherUsdot) {
    log.error = `Enrichment rejected for ${companyKey}: FMCSA data names USDOT ${otherUsdot}, not this company's USDOT`;
    logger.error('approve.enrichment_usdot_mismatch', { companyKey, incomingUsdot: otherUsdot });
    return log;
  }

  const existingRecord = existingRow as Record<string, unknown>;
  const storedSources = parseVerificationSources(existingRecord.verification_sources);
  const sources = buildMergedSources(input);
  const publishesFmcsa = planPublishedFmcsa(existingRecord, input) !== null;
  if (!publishesFmcsa && storedSources.fmcsa) sources.fmcsa = storedSources.fmcsa;
  if (storedSources.google) sources.google = storedSources.google;
  if (storedSources.public_scrape) sources.public_scrape = storedSources.public_scrape;
  const verificationSourcesJson = toJsonbColumn(sources, { label: 'verification_sources' });

  const verificationSourcesPatch: Record<string, unknown> = {
    verification_sources: verificationSourcesJson,
    verification_last_synced_at: new Date().toISOString(),
    reputation_score: input.reputationScore,
    coverage: input.coverage,
    last_updated: new Date().toISOString().slice(0, 10),
  };

  const legacyPatch: Record<string, unknown> = {
    ...verificationSourcesPatch,
  };

  const attempts: Array<{
    label: string;
    patch: Record<string, unknown>;
    mode: EnrichmentCopyLog['storageMode'];
    /** Adds the planned FMCSA columns. fmcsa_raw itself goes through the guarded writer. */
    writesFmcsaRaw?: boolean;
  }> = [
    { label: 'verification_sources_bundle', patch: verificationSourcesPatch, mode: 'verification_sources', writesFmcsaRaw: true },
    { label: 'legacy_full', patch: legacyPatch, mode: 'legacy_columns', writesFmcsaRaw: true },
    {
      label: 'ratings_only',
      writesFmcsaRaw: false,
      patch: stripKeys(verificationSourcesPatch, [
        'verification_sources',
        'verification_last_synced_at',
      ]),
      mode: 'ratings_only',
    },
  ];

  let lastError: string | undefined;

  for (const attempt of attempts) {
    if (!Object.keys(attempt.patch).length) continue;

    let error: { message: string; code?: string } | null = null;
    const writesFmcsa = attempt.writesFmcsaRaw === true && publishesFmcsa;
    if (writesFmcsa) {
      // fmcsa_raw is replaced through the shared guarded writer: replanned from the row it
      // replaces, audit carried forward, and compare-and-set against the row read above.
      const write = await guardedCompanyFmcsaUpdate({
        client: admin,
        companyId: String(existingRecord.id),
        initialRow: {
          ...existingRecord,
          usdot_number: (existingRecord.usdot_number as string | null | undefined) ?? null,
          fmcsa_raw: existingRecord.fmcsa_raw ?? null,
          updated_at: (existingRecord.updated_at as string | null | undefined) ?? null,
        },
        buildPatch: (current) => {
          const planned = planPublishedFmcsa(current, input);
          if (!planned) return null;
          return {
            patch: { ...attempt.patch, ...planned.columns },
            nextRaw: planned.raw,
            storedCarrierDropped: planned.droppedStoredCarrier,
          };
        },
      });
      if (!write.ok || write.status === 'skipped') {
        error = {
          message: write.error ?? `fmcsa_raw write ${write.status}`,
          code: write.status === 'error' ? undefined : `guarded_${write.status}`,
        };
      }
    } else {
      const result = await admin
        .from('companies')
        .update(attempt.patch)
        .or(`id.eq.${companyKey},slug.eq.${companyKey}`);
      error = result.error;
    }

    log.patchAttempts.push(attempt.label);

    if (!error) {
      log.storageMode = attempt.mode;
      log.copied.verification_sources = 'verification_sources' in attempt.patch;
      log.copied.google_data = false;
      log.copied.public_scrape_data = false;
      log.copied.fmcsa_raw = writesFmcsa;
      log.copied.overall_rating = false;
      log.copied.review_count = false;
      log.copied.bbb_rating = false;

      logger.info('approve.enrichment_copied', {
        companyKey,
        attempt: attempt.label,
        storageMode: attempt.mode,
        copied: log.copied,
        googleRating: log.googleRating,
        googleReviewCount: log.googleReviewCount,
        bbbRating: log.bbbRating,
        hasGoogleInSources: Boolean(storedSources.google),
        hasScrapeInSources: Boolean(storedSources.public_scrape),
      });

      return log;
    }

    lastError = error.message;

    if (!isMissingColumnError(error.message, error.code)) {
      log.error = error.message;
      logger.error('approve.enrichment_patch_failed', {
        companyKey,
        attempt: attempt.label,
        code: error.code,
        message: error.message,
      });
      return log;
    }

    logger.warn('approve.enrichment_patch_retry', {
      companyKey,
      attempt: attempt.label,
      message: error.message,
    });
  }

  log.error = lastError ?? 'Enrichment patch failed';
  logger.error('approve.enrichment_patch_exhausted', { companyKey, log });
  return log;
}