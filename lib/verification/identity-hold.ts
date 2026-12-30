import { isApiComparePublishable } from '@/lib/provider/api-publication';
import { isConsumerVisibleCompany } from '@/lib/provider/publication';
import type { PublicationState } from '@/lib/provider/types';

/**
 * MOVE-CRITICAL-CONTAINMENT-001
 * One read-only hold list. These USDOTs stay in the database.
 */

export const IDENTITY_HOLD_USDOTS = [
  '72029',
  '2861433',
  '4099070',
  '2972001',
  '716970',
  '4431487',
  '173472',
] as const;

const IDENTITY_HOLD_USDOT_SET = new Set<string>(IDENTITY_HOLD_USDOTS);

/** Whole-value match for SQL and PostgREST. Null and blank USDOTs do not match. */
export const IDENTITY_HOLD_USDOT_MATCH = `^[^0-9]*0*(${IDENTITY_HOLD_USDOTS.join('|')})[^0-9]*$`;

export function isIdentityHeldUsdot(value: string | null | undefined): boolean {
  const digits = (value ?? '').replace(/\D/g, '');
  if (!digits) return false;
  const trimmed = digits.replace(/^0+/, '') || digits;
  return IDENTITY_HOLD_USDOT_SET.has(digits) || IDENTITY_HOLD_USDOT_SET.has(trimmed);
}

export function isIdentityHeldCompany(company: {
  usdotNumber?: string | null;
}): boolean {
  return isIdentityHeldUsdot(company.usdotNumber);
}

/** API, Compare, Verify, share, and claim visibility. A missing publication state is not public. */
export function isContainedPublicCompany(company: {
  usdotNumber?: string | null;
  publicationState?: string | null;
}): boolean {
  return isApiComparePublishable(company) && !isIdentityHeldCompany(company);
}

/**
 * Directory pages keep a missing publication_state visible.
 * Internal states and identity holds stay off the page.
 */
export function isDirectoryListedCompany(company: {
  usdotNumber?: string | null;
  publicationState?: string | null;
}): boolean {
  return (
    isConsumerVisibleCompany({
      publicationState: (company.publicationState ?? null) as PublicationState | null,
    }) && !isIdentityHeldCompany(company)
  );
}
