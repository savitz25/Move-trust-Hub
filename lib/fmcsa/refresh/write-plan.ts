/**
 * The columns an FMCSA refresh may write, shared by the scheduled, batch, and
 * single-company paths.
 *
 * - `fmcsa_last_checked` moves only when the lookup returned this company's record with
 *   authority and out-of-service both observed. An attempt is recorded separately.
 * - An unknown observation leaves the stored column alone. It is cleared only when the stored
 *   record belonged to a different USDOT.
 * - `fmcsa_shipments` and `reputation_score` are never written here. FMCSA publishes no
 *   shipment count, and the score was derived from one.
 */
import { recordCarrierLookupFailure } from '@/lib/fmcsa/complaint-evidence';
import type { BuiltFmcsaPatch } from '@/lib/fmcsa/fmcsa-raw-write.mjs';
import type { FmcsaCarrierSnapshot, RefreshFailureKind } from '@/lib/fmcsa/refresh/types';

/** Attempt record inside fmcsa_raw. Removed by the next complete observation. */
export const FMCSA_REFRESH_ATTEMPT_KEY = '_fmcsaRefreshAttempt';

export type FmcsaRefreshAttempt = {
  at: string;
  /** failed: source did not answer. incomplete: record saved, evidence missing. review_hold: a person must look. */
  outcome: 'failed' | 'incomplete' | 'review_hold';
  reasons: string[];
  consecutive: number;
  /** Scheduled runs skip the company until then, so failures cannot fill every batch. */
  retryAfter: string;
};

const RETRY_DAYS = [1, 3, 7, 30] as const;
const REVIEW_HOLD_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

export function readRefreshAttempt(raw: unknown): FmcsaRefreshAttempt | null {
  const value = asRecord(raw)[FMCSA_REFRESH_ATTEMPT_KEY];
  return value && typeof value === 'object' ? (value as FmcsaRefreshAttempt) : null;
}

export function withoutRefreshAttempt(raw: unknown): Record<string, unknown> {
  const next = asRecord(raw);
  delete next[FMCSA_REFRESH_ATTEMPT_KEY];
  return next;
}

function withAttempt(
  raw: Record<string, unknown>,
  previousRaw: unknown,
  outcome: FmcsaRefreshAttempt['outcome'],
  reasons: string[],
  at: string
): Record<string, unknown> {
  const consecutive = (readRefreshAttempt(previousRaw)?.consecutive ?? 0) + 1;
  const days =
    outcome === 'review_hold'
      ? REVIEW_HOLD_DAYS
      : RETRY_DAYS[Math.min(consecutive, RETRY_DAYS.length) - 1]!;
  const attempt: FmcsaRefreshAttempt = {
    at,
    outcome,
    reasons,
    consecutive,
    retryAfter: new Date(Date.parse(at) + days * DAY_MS).toISOString(),
  };
  return { ...raw, [FMCSA_REFRESH_ATTEMPT_KEY]: attempt };
}

/** PostgREST `or` filter for companies whose last attempt allows another try. */
export function retryDueFilter(nowIso: string): string {
  const column = `fmcsa_raw->${FMCSA_REFRESH_ATTEMPT_KEY}->>retryAfter`;
  return `${column}.is.null,${column}.lt."${nowIso}"`;
}

export function isReviewHold(kind: RefreshFailureKind): boolean {
  return kind !== 'source_error';
}

/**
 * A lookup that produced nothing usable. Writes only fmcsa_raw: the attempt, and the failed
 * complaints check. No column changes, so every earlier observation and its date stay.
 */
export function failedLookupPatch(
  current: { fmcsa_raw?: unknown; usdot_number?: string | null },
  kind: RefreshFailureKind,
  at: string
): BuiltFmcsaPatch {
  const recorded = recordCarrierLookupFailure(current.fmcsa_raw, at, {
    currentUsdot: current.usdot_number,
    resultingUsdot: current.usdot_number,
  });
  return {
    patch: {},
    nextRaw: withAttempt(
      recorded.raw,
      current.fmcsa_raw,
      isReviewHold(kind) ? 'review_hold' : 'failed',
      [kind],
      at
    ),
  };
}

/** Authority and out-of-service status were both observed. */
export function isCompleteObservation(
  snapshot: Pick<FmcsaCarrierSnapshot, 'authorityActive' | 'outOfService'>
): boolean {
  return snapshot.authorityActive !== null && snapshot.outOfService !== null;
}

function observedOrCleared(
  column: string,
  value: boolean | null,
  storedCarrierDropped: boolean
): Record<string, boolean | null> {
  return value !== null || storedCarrierDropped ? { [column]: value } : {};
}

/** Regulatory columns for a record already matched to the company's exact USDOT. */
export function observedRegulatoryColumns(
  snapshot: FmcsaCarrierSnapshot,
  options: { storedCarrierDropped: boolean; dataHash: string; at: string }
): Record<string, unknown> {
  const dropped = options.storedCarrierDropped;
  return {
    fmcsa_safety_rating: snapshot.safetyRating,
    revocation_date: snapshot.revocationDate ?? null,
    fmcsa_legal_name: snapshot.legalName ?? null,
    ...observedOrCleared('authority_active', snapshot.authorityActive, dropped),
    ...observedOrCleared('out_of_service', snapshot.outOfService, dropped),
    ...(isCompleteObservation(snapshot)
      ? { data_hash: options.dataHash, fmcsa_last_checked: options.at, last_updated: options.at }
      : dropped
        ? { data_hash: null, fmcsa_last_checked: null }
        : {}),
  };
}

/** fmcsa_raw after a matched record: the attempt is cleared, or says what is still missing. */
export function rawAfterObservation(
  plannedRaw: unknown,
  previousRaw: unknown,
  snapshot: FmcsaCarrierSnapshot,
  at: string
): Record<string, unknown> {
  const next = withoutRefreshAttempt(plannedRaw);
  if (isCompleteObservation(snapshot)) return next;
  const gaps = snapshot.evidenceGaps?.length ? snapshot.evidenceGaps : ['evidence_incomplete'];
  return withAttempt(next, previousRaw, 'incomplete', gaps, at);
}
