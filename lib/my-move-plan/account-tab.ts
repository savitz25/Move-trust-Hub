import { releaseAccountPlanFromTab } from '@/lib/my-move-plan/plan-library';
import { ACCOUNT_PLAN_RELEASE_COOKIE } from '@/lib/save-my-move/account-plan-release-cookie';
import { rememberAccountPartition } from '@/lib/save-my-move/device-partition';

/** Sign-out, expiry, and account change all come through here. */
export function handleMoveAuthIdentity(nextAccountId: string | null): void {
  releaseAccountPlanFromTab(nextAccountId);
  rememberAccountPartition(nextAccountId);
}

/** Another tab removed the Supabase auth token. */
export function applyExternalAuthStorageEvent(key: string | null, newValue: string | null): boolean {
  if (!key || newValue) return false;
  if (!key.startsWith('sb-') || !key.includes('auth')) return false;
  handleMoveAuthIdentity(null);
  return true;
}

/** The server signed the account out. The cookie is shared by every tab. */
export function applyServerAccountPlanRelease(cookieHeader: string, clearCookie: () => void): boolean {
  const marker = `${ACCOUNT_PLAN_RELEASE_COOKIE}=1`;
  const present = cookieHeader.split(';').some((part) => part.trim() === marker);
  if (!present) return false;
  clearCookie();
  handleMoveAuthIdentity(null);
  return true;
}
