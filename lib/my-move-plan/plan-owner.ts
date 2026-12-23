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
