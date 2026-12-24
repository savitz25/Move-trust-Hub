import { activeAccountPartition } from '@/lib/save-my-move/device-partition';

/**
 * Automatic plan upload rules. The signed-in user id still comes only from
 * the server session. Callers pass the account they believe is signed in.
 */

export function cloudListMatchesTab(
  tabAccountId: string | null,
  listedForAccountId: string | null | undefined,
): boolean {
  return Boolean(listedForAccountId) && listedForAccountId === tabAccountId;
}

/** Read the signed-in account when the cloud list arrives, not when the request started. */
export function welcomeCloudListApplies(listedForAccountId: string | null | undefined): boolean {
  return cloudListMatchesTab(activeAccountPartition(), listedForAccountId);
}

/**
 * A saved row may be named on the welcome bar only when this viewer may see it.
 * A synced plan with no owner, and a plan labelled for someone else, stay hidden.
 */
export function welcomeSavedRowVisible(
  row: { owner?: string | null; cloudId?: string | null },
  viewerAccountId: string | null,
): boolean {
  const owner = row.owner ?? null;
  if (row.cloudId && owner == null) return false;
  if (owner && owner !== 'guest' && owner !== viewerAccountId) return false;
  return true;
}

export function cloudWriteDecision(
  sessionUserId: string | null,
  expectedAccountId: string | null | undefined,
): { ok: true } | { ok: false; error: string } {
  if (!sessionUserId) return { ok: false, error: 'Sign in required' };
  if (!expectedAccountId || expectedAccountId !== sessionUserId) {
    return { ok: false, error: 'account_mismatch' };
  }
  return { ok: true };
}

export function uploadStopped(
  expectedAccountId: string | null,
  currentAccountId: string | null,
): boolean {
  return expectedAccountId !== currentAccountId;
}
