import { attachQuoteCheckToActivePlan } from '@/lib/my-move-plan/active-plan';
import { labelTouchedPlans, releaseAccountPlanFromTab } from '@/lib/my-move-plan/plan-library';
import {
  abandonHeldQuoteChecks,
  bumpAccountEpoch,
  clearQuoteCheckAuthSeen,
  markIdentityCheckFinished,
  markIdentityCheckPending,
  quoteCheckSawSignedInBrowser,
  takeHeldQuoteChecks,
  takeTouchedPlanIds,
} from '@/lib/my-move-plan/plan-owner';
import { loadMyMovePlan, notifyMoveViewerChanged, releaseCalculatorForViewer } from '@/lib/my-move-plan/storage';
import { clearCompareDraft, clearCompareHandoffA } from '@/lib/move-quote-check/compare-engine';
import { clearQuoteCheckDraft, removeUnusedQuoteCheckCopies } from '@/lib/move-quote-check/local-report-store';
import { ACCOUNT_PLAN_RELEASE_COOKIE } from '@/lib/save-my-move/account-plan-release-cookie';
import { activeAccountPartition, isOpaqueAccountId, rememberAccountPartition } from '@/lib/save-my-move/device-partition';

export { markIdentityCheckPending };

/** Sign-out, account switch, deletion, and another tab removing the auth token. */
export function clearQuoteCheckOnAccountExit(): void {
  clearCompareHandoffA();
  clearCompareDraft();
  clearQuoteCheckDraft();
  abandonHeldQuoteChecks();
  clearQuoteCheckAuthSeen();
  removeUnusedQuoteCheckCopies();
}

function commitHeldQuoteChecks(nextAccountId: string | null): void {
  const held = takeHeldQuoteChecks();
  if (!isOpaqueAccountId(nextAccountId) && (quoteCheckSawSignedInBrowser() || held.some((item) => item.signedInBrowser))) {
    clearCompareHandoffA();
    clearCompareDraft();
    clearQuoteCheckDraft();
    clearQuoteCheckAuthSeen();
    return;
  }
  for (const item of held) attachQuoteCheckToActivePlan(item.input);
}

/** Sign-out, expiry, and account change all come through here. */
export function handleMoveAuthIdentity(nextAccountId: string | null): void {
  const previous = activeAccountPartition();
  const next = isOpaqueAccountId(nextAccountId) ? nextAccountId : null;
  const leavingAccount = isOpaqueAccountId(previous) && previous !== next;
  if (leavingAccount) clearQuoteCheckOnAccountExit();
  else removeUnusedQuoteCheckCopies();
  const sessionBefore = loadMyMovePlan();
  releaseAccountPlanFromTab(next);
  const removed = Boolean(sessionBefore && !loadMyMovePlan());
  const touched = takeTouchedPlanIds();
  // Remember the new partition before labelling, so the session owner is not dropped as stale.
  rememberAccountPartition(next);
  if (touched.length > 0) labelTouchedPlans(touched, next);
  releaseCalculatorForViewer(next, isOpaqueAccountId(previous) ? previous : null);
  const accountChanged = isOpaqueAccountId(previous) && previous !== next;
  if (accountChanged) {
    bumpAccountEpoch();
    notifyMoveViewerChanged();
  } else if (removed) {
    // The account is the same, but the tab copy is gone. Clear the screen anyway.
    notifyMoveViewerChanged();
  }
  markIdentityCheckFinished();
  if (!leavingAccount) commitHeldQuoteChecks(next);
}

/** Another tab removed the Supabase auth token. */
export function applyExternalAuthStorageEvent(key: string | null, newValue: string | null): boolean {
  if (!key || newValue) return false;
  if (!key.startsWith('sb-') || !key.includes('auth')) return false;
  clearQuoteCheckOnAccountExit();
  handleMoveAuthIdentity(null);
  return true;
}

/** The server signed the account out. The cookie is shared by every tab. */
export function applyServerAccountPlanRelease(cookieHeader: string, clearCookie: () => void): boolean {
  const marker = `${ACCOUNT_PLAN_RELEASE_COOKIE}=1`;
  const present = cookieHeader.split(';').some((part) => part.trim() === marker);
  if (!present) return false;
  clearCookie();
  return true;
}
