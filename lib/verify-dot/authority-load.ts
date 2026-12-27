/**
 * Verify DOT authority load.
 * A missing FMCSA authority payload is not "Not Authorized."
 * The local / in-state warning is only for an explicit FMCSA not-authorized record.
 */

import { findReviewedSaferSnapshot } from '@/lib/fmcsa/reviewed-safer-snapshots';
import {
  hasActiveInterstateOperatingAuthority,
  hasNotAuthorizedAuthoritySignal,
  isActiveBrokerInterstatePath,
  isFmcsaUsdotActive,
  type AuthorityRoutingInput,
} from '@/lib/fmcsa/authority-routing';
import { decodeSafetyRating } from '@/lib/fmcsa/regulatory-evidence';
import {
  isInactiveOrUnauthorizedUsdot,
  resolveVerifyDotBannerState,
  type VerifyDotBannerInput,
  type VerifyDotBannerState,
} from '@/lib/verify-dot/banner-state';
import type { FmcsaLookupReason } from '@/lib/verify-dot/fmcsa';

export type AuthorityLoadStatus = 'live' | 'missing' | 'not_authorized';

export type StoredAuthorityRecord = {
  text: string;
  asOfLabel: string;
};

export type AuthorityLoadDecision = {
  status: AuthorityLoadStatus;
  reason?: FmcsaLookupReason;
  storedAuthority: StoredAuthorityRecord | null;
  banner: VerifyDotBannerState;
  safetyLabel: string | null;
};

function norm(value: string | null | undefined): string {
  return (value ?? '').trim();
}

function authorityFieldsAreComplete(input: AuthorityRoutingInput): boolean {
  return [
    input.commonAuthorityStatus,
    input.contractAuthorityStatus,
    input.brokerAuthorityStatus,
  ].every((value) => norm(value).length > 0);
}

/** True when no operating-authority field was loaded. Empty is not "None." */
export function authorityFieldsAreMissing(input: AuthorityRoutingInput | null | undefined): boolean {
  if (!input) return true;
  const codes = [
    input.commonAuthorityStatus,
    input.contractAuthorityStatus,
    input.brokerAuthorityStatus,
  ].some((value) => norm(value).length > 0);
  if (codes && (hasActiveInterstateOperatingAuthority(input) || authorityFieldsAreComplete(input))) {
    return false;
  }
  if (codes) return true;
  const label = norm(input.authorityStatus);
  if (!label) return true;
  return /^authority status unknown$/i.test(label);
}

/** FMCSA actually said not authorized. A blank payload does not count. */
export function isExplicitNotAuthorized(input: AuthorityRoutingInput): boolean {
  if (authorityFieldsAreMissing(input)) return false;
  return hasNotAuthorizedAuthoritySignal(input);
}

export function formatStoredAsOf(iso: string): string {
  const day = iso.slice(0, 10);
  const parsed = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return day;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function safetyRatingLabel(value: string | null | undefined): string | null {
  const decoded = decodeSafetyRating(value);
  if (decoded) return decoded;
  const raw = norm(value);
  return raw || null;
}

export function storedAuthorityForUsdot(usdot: string | null | undefined): StoredAuthorityRecord | null {
  const snapshot = findReviewedSaferSnapshot(usdot);
  if (!snapshot?.authorityText?.trim()) return null;
  return {
    text: snapshot.authorityText.trim(),
    asOfLabel: formatStoredAsOf(snapshot.asOf),
  };
}

export function describeAuthorityLoad(input: {
  usdot?: string | null;
  preview?: VerifyDotBannerInput | null;
  safetyRating?: string | null;
  lookupReason?: FmcsaLookupReason | null;
  storedAuthority?: StoredAuthorityRecord | null;
}): AuthorityLoadDecision {
  const preview = input.preview ?? {};
  const missing = authorityFieldsAreMissing(preview);
  const explicitNotAuthorized = isExplicitNotAuthorized(preview);
  const livePositive =
    !missing &&
    !explicitNotAuthorized &&
    (hasActiveInterstateOperatingAuthority(preview) ||
      isActiveBrokerInterstatePath(preview, { requireCurrentAuthority: true }));

  const censusInactive = isInactiveOrUnauthorizedUsdot(preview);
  const liveCheckFailed =
    Boolean(input.lookupReason) &&
    input.lookupReason !== 'ok' &&
    input.lookupReason !== 'no_authority_fields';

  let status: AuthorityLoadStatus = 'live';
  if (liveCheckFailed) {
    status = 'missing';
  } else if (
    !censusInactive &&
    explicitNotAuthorized &&
    (isFmcsaUsdotActive(preview) || preview.authorityActive === false)
  ) {
    status = 'not_authorized';
  } else if (!censusInactive && (missing || !livePositive)) {
    status = 'missing';
  }

  const storedAuthority =
    status === 'missing'
      ? input.storedAuthority ?? storedAuthorityForUsdot(input.usdot)
      : null;
  const banner = resolveVerifyDotBannerState({
    ...preview,
    authorityRecordMissing: status === 'missing',
  });

  return {
    status,
    reason: status === 'missing' ? input.lookupReason ?? 'no_authority_fields' : undefined,
    storedAuthority,
    banner,
    safetyLabel: safetyRatingLabel(input.safetyRating),
  };
}
