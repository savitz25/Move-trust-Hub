/**
 * Two accounts share one browser tab. Quote Check must not cross that boundary.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyExternalAuthStorageEvent,
  clearQuoteCheckOnAccountExit,
  handleMoveAuthIdentity,
} from '@/lib/my-move-plan/account-tab';
import { attachQuoteCheckToActivePlan } from '@/lib/my-move-plan/active-plan';
import { PLAN_LIBRARY_KEY, listLocalPlans, upsertActivePlanFromState } from '@/lib/my-move-plan/plan-library';
import { markIdentityCheckPending } from '@/lib/my-move-plan/plan-owner';
import { loadMyMovePlan } from '@/lib/my-move-plan/storage';
import { EMPTY_PLAN_STATE } from '@/lib/my-move-plan/types';
import { saveCompareSummary, QUOTE_CHECK_COMPARE_SUMMARIES_KEY } from '@/lib/move-quote-check/compare-save';
import {
  COMPARE_DRAFT_CLEARED_EVENT,
  COMPARE_DRAFT_KEY,
  COMPARE_HANDOFF_KEY,
  loadCompareDraft,
  loadCompareHandoffA,
  saveCompareDraft,
  saveCompareHandoffA,
} from '@/lib/move-quote-check/compare-engine';
import {
  QUOTE_CHECK_DRAFT_KEY,
  loadQuoteCheckDraft,
  saveQuoteCheckDraft,
  saveQuoteCheckSummary,
} from '@/lib/move-quote-check/local-report-store';
import { clearAccountPartition, storageKeyFor } from '@/lib/save-my-move/device-partition';
import { DEFAULT_ANSWERS } from '@/lib/move-quote-check/types';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';
const SUMMARY_KEY = 'mth-quote-check-summaries-v1';
const AUTH_KEY = 'sb-local-auth-token';

function installBrowser() {
  const local = new Map<string, string>();
  const session = new Map<string, string>();
  const make = (mem: Map<string, string>) => ({
    getItem: (key: string) => (mem.has(key) ? mem.get(key)! : null),
    setItem: (key: string, value: string) => {
      mem.set(key, String(value));
    },
    removeItem: (key: string) => {
      mem.delete(key);
    },
    key: (index: number) => Array.from(mem.keys())[index] ?? null,
    get length() {
      return mem.size;
    },
  });
  Object.defineProperty(globalThis, 'localStorage', { value: make(local), configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: make(session), configurable: true });
  const listeners = new Map<string, Set<(event: Event) => void>>();
  Object.defineProperty(globalThis, 'window', {
    value: {
      dispatchEvent(event: Event) {
        for (const listener of listeners.get(event.type) ?? []) listener(event);
        return true;
      },
      addEventListener(type: string, listener: (event: Event) => void) {
        const set = listeners.get(type) ?? new Set<(event: Event) => void>();
        set.add(listener);
        listeners.set(type, set);
      },
      removeEventListener(type: string, listener: (event: Event) => void) {
        listeners.get(type)?.delete(listener);
      },
    },
    configurable: true,
  });
  return { local, session };
}

function quote(secret: string) {
  return {
    id: `qc-${secret}`,
    savedAt: '2026-12-27T00:00:00.000Z',
    estimateTypeLabel: 'Binding',
    summaryHeadline: secret,
    findingTitles: [secret],
    toolPath: '/tools/move-quote-check',
  };
}

function visibleText(): string {
  const listed = JSON.stringify(listLocalPlans({ includeArchived: true }));
  const sessionPlan = JSON.stringify(loadMyMovePlan());
  const handoff = sessionStorage.getItem(COMPARE_HANDOFF_KEY) || '';
  const guest = localStorage.getItem(PLAN_LIBRARY_KEY) || '';
  const summaries = localStorage.getItem(SUMMARY_KEY) || '';
  const compareSummaries = localStorage.getItem(QUOTE_CHECK_COMPARE_SUMMARIES_KEY) || '';
  const accountA = localStorage.getItem(storageKeyFor(PLAN_LIBRARY_KEY, ACCOUNT_A)) || '';
  const accountB = localStorage.getItem(storageKeyFor(PLAN_LIBRARY_KEY, ACCOUNT_B)) || '';
  return [listed, sessionPlan, handoff, guest, summaries, compareSummaries, accountA, accountB].join('\n');
}

function assertHiddenFrom(viewer: string | null, secret: string) {
  handleMoveAuthIdentity(viewer);
  const listed = JSON.stringify(listLocalPlans({ includeArchived: true }));
  const sessionPlan = JSON.stringify(loadMyMovePlan());
  const handoff = sessionStorage.getItem(COMPARE_HANDOFF_KEY) || '';
  const guest = localStorage.getItem(PLAN_LIBRARY_KEY) || '';
  assert.equal(listed.includes(secret), false, 'listed for the next person');
  assert.equal(sessionPlan.includes(secret), false, 'open tab');
  assert.equal(handoff.includes(secret), false, 'estimate A handoff');
  assert.equal(guest.includes(secret), false, 'guest library');
  assert.equal(localStorage.getItem(SUMMARY_KEY), null);
  assert.equal(localStorage.getItem(QUOTE_CHECK_COMPARE_SUMMARIES_KEY), null);
}

test('a saved quote check and comparison stay with that account in both directions', () => {
  for (const [owner, other, secret] of [
    [ACCOUNT_A, ACCOUNT_B, 'A_QUOTE_SECRET'],
    [ACCOUNT_B, ACCOUNT_A, 'B_QUOTE_SECRET'],
  ] as const) {
    installBrowser();
    handleMoveAuthIdentity(owner);
    attachQuoteCheckToActivePlan(quote(secret));
    saveCompareHandoffA({ ...DEFAULT_ANSWERS, companyName: secret });
    localStorage.setItem(SUMMARY_KEY, JSON.stringify([{ id: 'old', summaryHeadline: secret }]));
    localStorage.setItem(QUOTE_CHECK_COMPARE_SUMMARIES_KEY, JSON.stringify([{ id: 'old', companyA: secret }]));
    assert.equal(loadCompareHandoffA()?.companyName, secret);
    assert.equal(JSON.stringify(listLocalPlans({ includeArchived: true })).includes(secret), true);

    handleMoveAuthIdentity(owner);
    assert.equal(loadCompareHandoffA()?.companyName, secret, 'same account refresh keeps estimate A');

    clearQuoteCheckOnAccountExit();
    handleMoveAuthIdentity(null);
    assertHiddenFrom(other, secret);
    assert.equal((localStorage.getItem(storageKeyFor(PLAN_LIBRARY_KEY, other)) || '').includes(secret), false);
  }
});

test('a quote check saved while the sign-in check is pending is not visible until that account is known', () => {
  for (const [owner, other, secret] of [
    [ACCOUNT_A, ACCOUNT_B, 'A_PENDING_SECRET'],
    [ACCOUNT_B, ACCOUNT_A, 'B_PENDING_SECRET'],
  ] as const) {
    installBrowser();
    localStorage.setItem(AUTH_KEY, 'session');
    markIdentityCheckPending();
    attachQuoteCheckToActivePlan(quote(secret));
    saveCompareHandoffA({ ...DEFAULT_ANSWERS, companyName: secret });
    const shared = [
      localStorage.getItem(PLAN_LIBRARY_KEY) || '',
      localStorage.getItem(storageKeyFor(PLAN_LIBRARY_KEY, owner)) || '',
      localStorage.getItem(storageKeyFor(PLAN_LIBRARY_KEY, other)) || '',
      localStorage.getItem(SUMMARY_KEY) || '',
      localStorage.getItem(QUOTE_CHECK_COMPARE_SUMMARIES_KEY) || '',
    ].join('\n');
    assert.equal(shared.includes(secret), false, 'pending save is not in the shared library');
    assert.equal(sessionStorage.getItem(COMPARE_HANDOFF_KEY)?.includes(secret), true);

    handleMoveAuthIdentity(owner);
    assert.equal(JSON.stringify(listLocalPlans({ includeArchived: true })).includes(secret), true);
    assert.equal((localStorage.getItem(PLAN_LIBRARY_KEY) || '').includes(secret), false);
    assert.equal(loadCompareHandoffA()?.companyName, secret);

    handleMoveAuthIdentity(null);
    assertHiddenFrom(other, secret);
  }
});

test('closing the tab during a pending signed-in save leaves nothing for the next account', () => {
  const browser = installBrowser();
  localStorage.setItem(AUTH_KEY, 'session');
  markIdentityCheckPending();
  attachQuoteCheckToActivePlan(quote('CLOSED_TAB_SECRET'));
  saveCompareHandoffA({ ...DEFAULT_ANSWERS, companyName: 'CLOSED_TAB_SECRET' });
  browser.session.clear();
  assert.equal(visibleText().includes('CLOSED_TAB_SECRET'), false);
  handleMoveAuthIdentity(ACCOUNT_B);
  assert.equal(visibleText().includes('CLOSED_TAB_SECRET'), false);
});

test('sign-out from another tab drops a pending quote check and estimate A', () => {
  installBrowser();
  localStorage.setItem(AUTH_KEY, 'session');
  markIdentityCheckPending();
  attachQuoteCheckToActivePlan(quote('OTHER_TAB_SECRET'));
  saveCompareHandoffA({ ...DEFAULT_ANSWERS, companyName: 'OTHER_TAB_SECRET' });
  assert.equal(applyExternalAuthStorageEvent(AUTH_KEY, null), true);
  assert.equal(visibleText().includes('OTHER_TAB_SECRET'), false);
  assertHiddenFrom(ACCOUNT_B, 'OTHER_TAB_SECRET');
  assert.equal(applyExternalAuthStorageEvent('unrelated', null), false);
});

test('a genuine guest quote check and comparison remain after the sign-in check', () => {
  installBrowser();
  markIdentityCheckPending();
  attachQuoteCheckToActivePlan(quote('GUEST_QUOTE_SECRET'));
  saveCompareHandoffA({ ...DEFAULT_ANSWERS, companyName: 'GUEST_QUOTE_SECRET' });
  assert.equal((localStorage.getItem(PLAN_LIBRARY_KEY) || '').includes('GUEST_QUOTE_SECRET'), false);
  handleMoveAuthIdentity(null);
  const rows = listLocalPlans({ includeArchived: true });
  assert.equal(rows.some((row) => row.owner === 'guest' && JSON.stringify(row).includes('GUEST_QUOTE_SECRET')), true);
  assert.equal(loadCompareHandoffA()?.companyName, 'GUEST_QUOTE_SECRET');
});

test('account deletion removes that account quote check from the shared browser', () => {
  installBrowser();
  handleMoveAuthIdentity(ACCOUNT_A);
  attachQuoteCheckToActivePlan(quote('DELETED_ACCOUNT_SECRET'));
  saveCompareHandoffA({ ...DEFAULT_ANSWERS, companyName: 'DELETED_ACCOUNT_SECRET' });
  clearAccountPartition(localStorage, ACCOUNT_A, [PLAN_LIBRARY_KEY, 'mth-local-saved-movers']);
  clearQuoteCheckOnAccountExit();
  handleMoveAuthIdentity(null);
  assert.equal(localStorage.getItem(storageKeyFor(PLAN_LIBRARY_KEY, ACCOUNT_A)), null);
  assertHiddenFrom(ACCOUNT_B, 'DELETED_ACCOUNT_SECRET');
});

function saveBothDrafts(secret: string) {
  saveQuoteCheckDraft({
    step: 'report',
    answers: { ...DEFAULT_ANSWERS, companyName: secret },
  });
  saveCompareDraft({
    phase: 'report',
    answersA: { ...DEFAULT_ANSWERS, companyName: secret },
    answersB: { ...DEFAULT_ANSWERS, companyName: `${secret}_B` },
  });
  saveCompareHandoffA({ ...DEFAULT_ANSWERS, companyName: secret });
}

function assertDraftsGone(secret: string) {
  assert.equal(loadQuoteCheckDraft(), null);
  assert.equal(loadCompareDraft(), null, 'the comparison cannot be restored');
  assert.equal(loadCompareHandoffA(), null);
  assert.equal(sessionStorage.getItem(QUOTE_CHECK_DRAFT_KEY), null);
  assert.equal(sessionStorage.getItem(COMPARE_DRAFT_KEY), null);
  assert.equal(sessionStorage.getItem(COMPARE_HANDOFF_KEY), null);
  assert.equal(sessionStorage.getItem(QUOTE_CHECK_DRAFT_KEY)?.includes(secret) ?? false, false);
  assert.equal(sessionStorage.getItem(COMPARE_DRAFT_KEY)?.includes(secret) ?? false, false);
}

test('another account cannot restore a quote check draft or a comparison after sign-out or a switch', () => {
  for (const [owner, other, secret] of [
    [ACCOUNT_A, ACCOUNT_B, 'A_COMPARE_DRAFT'],
    [ACCOUNT_B, ACCOUNT_A, 'B_COMPARE_DRAFT'],
  ] as const) {
    installBrowser();
    let displayedComparison = secret;
    window.addEventListener(COMPARE_DRAFT_CLEARED_EVENT, () => {
      displayedComparison = '';
    });
    handleMoveAuthIdentity(owner);
    saveBothDrafts(secret);
    handleMoveAuthIdentity(owner);
    assert.equal(displayedComparison, secret, 'same account refresh leaves the comparison on screen');
    assert.equal(loadCompareDraft()?.answersA.companyName, secret, 'same account refresh keeps the comparison');
    assert.equal(loadCompareDraft()?.phase, 'report');
    assert.equal(loadQuoteCheckDraft()?.answers.companyName, secret);
    assert.equal(loadCompareHandoffA()?.companyName, secret);

    handleMoveAuthIdentity(other);
    assert.equal(displayedComparison, '', 'the comparison leaves the screen');
    assertDraftsGone(secret);

    installBrowser();
    handleMoveAuthIdentity(owner);
    saveBothDrafts(secret);
    clearQuoteCheckOnAccountExit();
    handleMoveAuthIdentity(null);
    assertDraftsGone(secret);
    handleMoveAuthIdentity(other);
    assertDraftsGone(secret);

    installBrowser();
    handleMoveAuthIdentity(owner);
    localStorage.setItem(AUTH_KEY, 'session');
    saveBothDrafts(secret);
    assert.equal(applyExternalAuthStorageEvent(AUTH_KEY, null), true);
    assertDraftsGone(secret);
    handleMoveAuthIdentity(other);
    assertDraftsGone(secret);
  }
});

test('a guest keeps the quote check draft and the comparison after the sign-in check', () => {
  installBrowser();
  markIdentityCheckPending();
  saveBothDrafts('GUEST_COMPARE_DRAFT');
  handleMoveAuthIdentity(null);
  assert.equal(loadCompareDraft()?.answersA.companyName, 'GUEST_COMPARE_DRAFT');
  assert.equal(loadCompareDraft()?.answersB.companyName, 'GUEST_COMPARE_DRAFT_B');
  assert.equal(loadQuoteCheckDraft()?.answers.companyName, 'GUEST_COMPARE_DRAFT');
  assert.equal(loadCompareHandoffA()?.companyName, 'GUEST_COMPARE_DRAFT');
});

test('quote-check-only library writes wait out the sign-in check and duplicate copies are not written', () => {
  installBrowser();
  markIdentityCheckPending();
  const saved = upsertActivePlanFromState({
    ...EMPTY_PLAN_STATE,
    quoteChecks: [quote('LIBRARY_ONLY_SECRET')],
  });
  assert.equal(saved, null);
  assert.equal(visibleText().includes('LIBRARY_ONLY_SECRET'), false);
  const summary = saveQuoteCheckSummary({
    estimateType: 'binding',
    estimateTypeLabel: 'Binding',
    summaryHeadline: 'DUPLICATE_SUMMARY',
    findingIds: ['deposit'],
    findingTitles: ['DUPLICATE_SUMMARY'],
  });
  const compared = saveCompareSummary({
    companyA: 'DUPLICATE_COMPARE',
    companyB: 'Other',
    calloutTitles: ['DUPLICATE_COMPARE'],
  });
  assert.equal(typeof summary.id, 'string');
  assert.equal(typeof compared.id, 'string');
  assert.equal(localStorage.getItem(SUMMARY_KEY), null);
  assert.equal(localStorage.getItem(QUOTE_CHECK_COMPARE_SUMMARIES_KEY), null);
  localStorage.setItem(SUMMARY_KEY, 'leftover');
  localStorage.setItem(QUOTE_CHECK_COMPARE_SUMMARIES_KEY, 'leftover');
  handleMoveAuthIdentity(null);
  assert.equal(localStorage.getItem(SUMMARY_KEY), null);
  assert.equal(localStorage.getItem(QUOTE_CHECK_COMPARE_SUMMARIES_KEY), null);
});
