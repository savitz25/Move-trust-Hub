/**
 * Who a plan row or this tab's copy belongs to.
 * A missing label is an unknown owner. It is not a guest plan.
 */

import { activeAccountPartition, isOpaqueAccountId } from '@/lib/save-my-move/device-partition';

export const IDENTITY_PENDING_KEY = 'mth-move-identity-pending';
export const IDENTITY_CHECKED_KEY = 'mth-move-identity-checked';
export const TOUCHED_PLAN_IDS_KEY = 'mth-move-plans-touched';
export const ACCOUNT_EPOCH_KEY = 'mth-move-account-epoch';

export type PlanOwnerLabel = 'guest' | string;

export function normalizePlanOwner(value: unknown): PlanOwnerLabel | undefined {
  if (value === 'guest') return 'guest';
  if (typeof value === 'string' && isOpaqueAccountId(value)) return value;
  return undefined;
}

export function isIdentityPending(): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(IDENTITY_PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

export function hasFinishedIdentityCheck(): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(IDENTITY_CHECKED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markIdentityCheckFinished(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(IDENTITY_CHECKED_KEY, '1');
  } catch {
    // The next save stays unlabelled until a later check can record itself.
  }
}

/**
 * A fresh tab has not finished the sign-in check. Mark it pending before any
 * child can save. A tab that already finished is left alone.
 */
export function armIdentityCheckIfUnchecked(): void {
  if (hasFinishedIdentityCheck()) return;
  markIdentityCheckPending();
}

/** The sign-in check has not finished. Rows saved now stay unlabelled until it does. */
export function markIdentityCheckPending(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(IDENTITY_PENDING_KEY, '1');
    if (browserHadAuthToken()) sessionStorage.setItem(QUOTE_CHECK_AUTH_SEEN_KEY, '1');
  } catch {
    // Session storage can be blocked. The row then stays unlabelled.
  }
}

export function noteTouchedPlan(id: string): void {
  if (!id || !isIdentityPending() || typeof sessionStorage === 'undefined') return;
  try {
    const parsed = JSON.parse(sessionStorage.getItem(TOUCHED_PLAN_IDS_KEY) || '[]') as unknown;
    const ids = Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
    if (!ids.includes(id)) ids.push(id);
    sessionStorage.setItem(TOUCHED_PLAN_IDS_KEY, JSON.stringify(ids));
  } catch {
    // ignore
  }
}

/** Read the ids this page load touched and end the pending window. */
export function takeTouchedPlanIds(): string[] {
  if (typeof sessionStorage === 'undefined') return [];
  try {
    const parsed = JSON.parse(sessionStorage.getItem(TOUCHED_PLAN_IDS_KEY) || '[]') as unknown;
    sessionStorage.removeItem(TOUCHED_PLAN_IDS_KEY);
    sessionStorage.removeItem(IDENTITY_PENDING_KEY);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function readAccountEpoch(): string {
  if (typeof sessionStorage === 'undefined') return '0';
  try {
    return sessionStorage.getItem(ACCOUNT_EPOCH_KEY) || '0';
  } catch {
    return '0';
  }
}

export function bumpAccountEpoch(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    const next = String((Number(readAccountEpoch()) || 0) + 1);
    sessionStorage.setItem(ACCOUNT_EPOCH_KEY, next);
  } catch {
    // ignore
  }
}

/**
 * A write that started under an account must not land after that account is gone.
 * An unlabelled write is not stale; the caller decides whether it is guest or unknown.
 */
export function staleAccountWrite(owner: unknown): boolean {
  const label = normalizePlanOwner(owner);
  if (!label || label === 'guest') return false;
  return label !== activeAccountPartition();
}

/** Owner for a brand-new row. Undefined means the sign-in check has not finished. */
export function ownerForNewPlan(): PlanOwnerLabel | undefined {
  if (isIdentityPending()) return undefined;
  const account = activeAccountPartition();
  if (isOpaqueAccountId(account)) return account;
  return 'guest';
}

/** Quote Check saved before the sign-in check finishes. Session-only, never the shared library. */
export const HELD_QUOTE_CHECKS_KEY = 'mth-quote-check-held-v1';
const QUOTE_CHECK_AUTH_SEEN_KEY = 'mth-quote-check-auth-seen';

export function quoteCheckSawSignedInBrowser(): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(QUOTE_CHECK_AUTH_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearQuoteCheckAuthSeen(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(QUOTE_CHECK_AUTH_SEEN_KEY);
  } catch {
    // ignore
  }
}

export type HeldQuoteCheckInput = {
  id: string;
  savedAt: string;
  estimateTypeLabel: string;
  summaryHeadline: string;
  findingTitles: string[];
  usdot?: string;
  companyName?: string;
  toolPath?: string;
};

export type HeldQuoteCheck = {
  input: HeldQuoteCheckInput;
  /** An auth token was already in this browser, so this must not be published as a guest plan. */
  signedInBrowser: boolean;
};

function browserHadAuthToken(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key && key.startsWith('sb-') && key.includes('auth') && localStorage.getItem(key)) return true;
    }
  } catch {
    return false;
  }
  return false;
}

function isHeldInput(value: unknown): value is HeldQuoteCheckInput {
  if (!value || typeof value !== 'object') return false;
  const row = value as HeldQuoteCheckInput;
  return typeof row.id === 'string'
    && typeof row.savedAt === 'string'
    && typeof row.estimateTypeLabel === 'string'
    && typeof row.summaryHeadline === 'string'
    && Array.isArray(row.findingTitles);
}

export function holdQuoteCheckUntilIdentity(input: HeldQuoteCheckInput): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    const parsed = JSON.parse(sessionStorage.getItem(HELD_QUOTE_CHECKS_KEY) || '[]') as unknown;
    const rows = Array.isArray(parsed) ? parsed.filter((item): item is HeldQuoteCheck => {
      return Boolean(item && typeof item === 'object' && isHeldInput((item as HeldQuoteCheck).input));
    }) : [];
    rows.push({ input, signedInBrowser: browserHadAuthToken() });
    sessionStorage.setItem(HELD_QUOTE_CHECKS_KEY, JSON.stringify(rows));
  } catch {
    // No shared-library write. A blocked session cannot publish the quote check.
  }
}

export function abandonHeldQuoteChecks(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(HELD_QUOTE_CHECKS_KEY);
  } catch {
    // ignore
  }
}

export function takeHeldQuoteChecks(): HeldQuoteCheck[] {
  if (typeof sessionStorage === 'undefined') return [];
  try {
    const parsed = JSON.parse(sessionStorage.getItem(HELD_QUOTE_CHECKS_KEY) || '[]') as unknown;
    sessionStorage.removeItem(HELD_QUOTE_CHECKS_KEY);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is HeldQuoteCheck => {
      return Boolean(item && typeof item === 'object' && isHeldInput((item as HeldQuoteCheck).input));
    });
  } catch {
    return [];
  }
}
