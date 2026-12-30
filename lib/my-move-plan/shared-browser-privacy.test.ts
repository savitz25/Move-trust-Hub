import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  applyServerAccountPlanRelease,
  handleMoveAuthIdentity,
} from './account-tab';
import { ensureActivePlanInSession, saveActiveGuestPlan } from './active-plan';
import {
  ACTIVE_PLAN_ID_KEY,
  PLAN_LIBRARY_KEY,
  getActivePlanId,
  listLocalPlans,
  mergeCloudPlansIntoLocal,
  openPlanInSession,
  renameLocalPlan,
  snapshotSessionPlanToLibrary,
  upsertLocalWithCloudId,
} from './plan-library';
import { cloudListMatchesTab } from './account-upload';
import { localPlansToInsert } from './plan-sync';
import { MY_MOVE_PLAN_EVENT, saveMyMovePlan } from './storage';
import { EMPTY_PLAN_STATE, MY_MOVE_PLAN_STORAGE_KEY, type MyMovePlanState } from './types';
import { ACCOUNT_PLAN_RELEASE_COOKIE } from '@/lib/save-my-move/account-plan-release-cookie';
import { activeAccountPartition, storageKeyFor } from '@/lib/save-my-move/device-partition';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';

function quoteCheck(finding: string) {
  return {
    id: `qc-${finding}`,
    savedAt: '2026-12-23T00:00:00.000Z',
    estimateTypeLabel: 'Binding',
    summaryHeadline: 'Deposit needs a closer look',
    findingTitles: [finding],
    toolPath: '/tools/move-quote-check',
  };
}

function planWith(finding: string, from = 'Newark, NJ'): MyMovePlanState {
  return {
    ...EMPTY_PLAN_STATE,
    fromPlace: { label: from, city: from.split(',')[0] ?? from, stateCode: 'NJ' },
    quoteChecks: [quoteCheck(finding)],
  } as MyMovePlanState;
}

function installBrowser() {
  const local = new Map<string, string>();
  const tabs = new Map<string, Map<string, string>>();
  const cookies = new Map<string, string>();
  const listeners = new Map<string, Array<() => void>>();
  let planEvents = 0;
  const make = (mem: Map<string, string>) => ({
    getItem: (key: string) => (mem.has(key) ? mem.get(key)! : null),
    setItem: (key: string, value: string) => {
      mem.set(key, value);
    },
    removeItem: (key: string) => {
      mem.delete(key);
    },
    key: (index: number) => Array.from(mem.keys())[index] ?? null,
    get length() {
      return mem.size;
    },
  });
  const browser = {
    cookies,
    get planEvents() {
      return planEvents;
    },
    resetEvents() {
      planEvents = 0;
    },
    cookieHeader() {
      return Array.from(cookies).map(([key, value]) => `${key}=${value}`).join('; ');
    },
    use(name: string) {
      if (!tabs.has(name)) tabs.set(name, new Map());
      Object.defineProperty(globalThis, 'localStorage', { value: make(local), configurable: true });
      Object.defineProperty(globalThis, 'sessionStorage', { value: make(tabs.get(name)!), configurable: true });
      Object.defineProperty(globalThis, 'window', {
        value: {
          addEventListener(type: string, fn: () => void) {
            const list = listeners.get(type) ?? [];
            list.push(fn);
            listeners.set(type, list);
          },
          removeEventListener(type: string, fn: () => void) {
            listeners.set(type, (listeners.get(type) ?? []).filter((item) => item !== fn));
          },
          dispatchEvent(event: { type?: string }) {
            const type = event?.type ?? '';
            if (type === MY_MOVE_PLAN_EVENT) {
              planEvents += 1;
              if (planEvents > 40) throw new Error('plan event loop');
            }
            for (const fn of listeners.get(type) ?? []) fn();
            if (type === MY_MOVE_PLAN_EVENT) ensureActivePlanInSession();
            return true;
          },
        },
        configurable: true,
      });
      Object.defineProperty(globalThis, 'document', {
        value: {
          get cookie() {
            return browser.cookieHeader();
          },
          set cookie(raw: string) {
            const [pair] = String(raw).split(';');
            const eq = pair.indexOf('=');
            const key = pair.slice(0, eq).trim();
            if (/Max-Age=0/i.test(raw)) cookies.delete(key);
            else cookies.set(key, pair.slice(eq + 1).trim());
          },
        },
        configurable: true,
      });
    },
  };
  browser.use('t1');
  return browser;
}

function notSeen(marker: string, accountId?: string | null) {
  const session = sessionStorage.getItem(MY_MOVE_PLAN_STORAGE_KEY) || '';
  const screen = JSON.stringify(ensureActivePlanInSession());
  const list = JSON.stringify(listLocalPlans({ includeArchived: true }));
  const guest = localStorage.getItem(PLAN_LIBRARY_KEY) || '';
  const inserts = JSON.stringify(localPlansToInsert(listLocalPlans({ includeArchived: true }), [], accountId));
  for (const [place, text] of [
    ['session', session],
    ['screen', screen],
    ['list', list],
    ['guest', guest],
    ['insert', inserts],
  ] as const) {
    assert.equal(text.includes(marker), false, `${place} still has ${marker}`);
  }
}

function seen(marker: string) {
  const list = JSON.stringify(listLocalPlans({ includeArchived: true }));
  const screen = JSON.stringify(ensureActivePlanInSession());
  assert.equal(list.includes(marker), true);
  assert.equal(screen.includes(marker), true);
}

test('T1: S3, then B refreshes reports in tab 2, and a third tab stays clear', () => {
  const browser = installBrowser();
  browser.use('t1');
  handleMoveAuthIdentity(ACCOUNT_A);
  mergeCloudPlansIntoLocal([{
    id: 'cloud-a',
    name: 'A',
    plan: planWith('A_ONLY_FINDING'),
    archived: false,
    created_at: '2026-12-20T00:00:00.000Z',
    updated_at: '2026-12-22T00:00:00.000Z',
  }]);
  openPlanInSession(listLocalPlans({ includeArchived: true }).find((plan) => plan.cloudId === 'cloud-a')!.id);
  browser.use('t2');
  handleMoveAuthIdentity(ACCOUNT_A);
  openPlanInSession(listLocalPlans({ includeArchived: true }).find((plan) => plan.cloudId === 'cloud-a')!.id);
  browser.use('t1');
  handleMoveAuthIdentity(null);
  browser.use('t2');
  handleMoveAuthIdentity(null);
  snapshotSessionPlanToLibrary();
  handleMoveAuthIdentity(ACCOUNT_B);
  snapshotSessionPlanToLibrary();
  notSeen('A_ONLY_FINDING', ACCOUNT_B);
  browser.use('t3');
  handleMoveAuthIdentity(null);
  notSeen('A_ONLY_FINDING');
  browser.use('t1');
  notSeen('A_ONLY_FINDING');
});

test('T2: S8b checked inside each tab', () => {
  const browser = installBrowser();
  browser.use('t1');
  handleMoveAuthIdentity(ACCOUNT_A);
  mergeCloudPlansIntoLocal([{
    id: 'cloud-a',
    name: 'A',
    plan: planWith('A_ONLY_FINDING'),
    archived: false,
    created_at: '2026-12-20T00:00:00.000Z',
    updated_at: '2026-12-22T00:00:00.000Z',
  }]);
  openPlanInSession(listLocalPlans({ includeArchived: true }).find((plan) => plan.cloudId === 'cloud-a')!.id);
  browser.use('t2');
  handleMoveAuthIdentity(ACCOUNT_A);
  openPlanInSession(listLocalPlans({ includeArchived: true }).find((plan) => plan.cloudId === 'cloud-a')!.id);
  document.cookie = `${ACCOUNT_PLAN_RELEASE_COOKIE}=1`;
  browser.use('t1');
  assert.equal(applyServerAccountPlanRelease(document.cookie, () => {
    document.cookie = `${ACCOUNT_PLAN_RELEASE_COOKIE}=; Path=/; Max-Age=0`;
  }), true);
  handleMoveAuthIdentity(null);
  notSeen('A_ONLY_FINDING');
  browser.use('t2');
  assert.equal(applyServerAccountPlanRelease(document.cookie, () => {
    document.cookie = `${ACCOUNT_PLAN_RELEASE_COOKIE}=; Path=/; Max-Age=0`;
  }), false);
  handleMoveAuthIdentity(null);
  notSeen('A_ONLY_FINDING');
});

test('T3: a plan A saved locally is hidden from guest and B, then returns to A', () => {
  installBrowser().use('t1');
  handleMoveAuthIdentity(ACCOUNT_A);
  saveActiveGuestPlan(planWith('A_UNSYNCED_FINDING', 'Trenton, NJ'));
  const id = getActivePlanId();
  handleMoveAuthIdentity(null);
  notSeen('A_UNSYNCED_FINDING');
  handleMoveAuthIdentity(ACCOUNT_B);
  notSeen('A_UNSYNCED_FINDING', ACCOUNT_B);
  handleMoveAuthIdentity(ACCOUNT_A);
  const returned = listLocalPlans({ includeArchived: true }).find((plan) => plan.id === id);
  assert.ok(returned);
  assert.equal(returned.plan.fromPlace?.label, 'Trenton, NJ');
  openPlanInSession(returned.id);
  seen('A_UNSYNCED_FINDING');
  const inserts = localPlansToInsert(listLocalPlans({ includeArchived: true }), [], ACCOUNT_A);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0]?.id, id);
  assert.equal(inserts[0]?.plan.fromPlace?.label, 'Trenton, NJ');
});

test('T4: A claiming a guest plan hides the edits, and A gets them back', () => {
  installBrowser().use('t1');
  handleMoveAuthIdentity(null);
  saveActiveGuestPlan(planWith('GUEST_BASE'));
  const id = getActivePlanId();
  assert.ok(id);
  handleMoveAuthIdentity(ACCOUNT_A);
  const current = ensureActivePlanInSession();
  assert.ok(current);
  saveActiveGuestPlan({
    ...current,
    quoteChecks: [...(current.quoteChecks ?? []), quoteCheck('A_ADDED_FINDING')],
  });
  assert.equal(getActivePlanId(), id);
  handleMoveAuthIdentity(null);
  notSeen('A_ADDED_FINDING');
  notSeen('GUEST_BASE');
  handleMoveAuthIdentity(ACCOUNT_B);
  notSeen('A_ADDED_FINDING', ACCOUNT_B);
  handleMoveAuthIdentity(ACCOUNT_A);
  const returned = listLocalPlans({ includeArchived: true }).find((plan) => plan.id === id);
  assert.ok(returned);
  openPlanInSession(returned.id);
  seen('A_ADDED_FINDING');
  seen('GUEST_BASE');
  const row = listLocalPlans({ includeArchived: true }).find((plan) => plan.id === id);
  assert.equal(row?.owner, ACCOUNT_A);
  assert.equal(localStorage.getItem(PLAN_LIBRARY_KEY)?.includes(id), false);
});

test('T5: opening, step change, and mileage fill do not claim a guest plan', () => {
  installBrowser().use('t1');
  handleMoveAuthIdentity(null);
  saveActiveGuestPlan(planWith('GUEST_BEFORE_SIGNIN'));
  const id = getActivePlanId();
  handleMoveAuthIdentity(ACCOUNT_A);
  openPlanInSession(id!);
  const opened = ensureActivePlanInSession();
  assert.ok(opened);
  saveActiveGuestPlan({ ...opened, step: 'shortlist' });
  saveActiveGuestPlan({ ...ensureActivePlanInSession()!, drivingMiles: 418 });
  handleMoveAuthIdentity(null);
  seen('GUEST_BEFORE_SIGNIN');
  assert.equal(getActivePlanId(), id);
  const row = listLocalPlans({ includeArchived: true }).find((plan) => plan.id === id);
  assert.equal(row?.owner === ACCOUNT_A, false);
  assert.equal((localStorage.getItem(PLAN_LIBRARY_KEY) || '').includes('GUEST_BEFORE_SIGNIN'), true);
});

test('T6: a guest plan uploaded by A is hidden after sign-out', () => {
  installBrowser().use('t1');
  handleMoveAuthIdentity(null);
  saveActiveGuestPlan(planWith('GUEST_THEN_CLAIMED'));
  const id = getActivePlanId();
  assert.ok(id);
  handleMoveAuthIdentity(ACCOUNT_A);
  const before = localPlansToInsert(listLocalPlans({ includeArchived: true }), [], ACCOUNT_A);
  assert.equal(before.filter((plan) => plan.id === id).length, 1);
  upsertLocalWithCloudId(id, 'cloud-claimed');
  const after = localPlansToInsert(listLocalPlans({ includeArchived: true }), [], ACCOUNT_A);
  assert.equal(after.filter((plan) => plan.id === id).length, 0);
  handleMoveAuthIdentity(null);
  notSeen('GUEST_THEN_CLAIMED');
});

test('T7: a save before the sign-in check is labelled when the check returns', async () => {
  const tab = await import('./account-tab');
  const mark = (tab as { markIdentityCheckPending?: () => void }).markIdentityCheckPending;
  assert.equal(typeof mark, 'function');
  installBrowser().use('t1');
  mark!();
  saveActiveGuestPlan(planWith('A_EARLY_FINDING'));
  const earlyId = getActivePlanId();
  assert.equal(listLocalPlans({ includeArchived: true }).find((plan) => plan.id === earlyId)?.owner, undefined);
  handleMoveAuthIdentity(ACCOUNT_A);
  assert.equal(listLocalPlans({ includeArchived: true }).find((plan) => plan.id === earlyId)?.owner, ACCOUNT_A);
  assert.equal((localStorage.getItem(storageKeyFor(PLAN_LIBRARY_KEY, ACCOUNT_A)) || '').includes('A_EARLY_FINDING'), true);
  handleMoveAuthIdentity(null);
  notSeen('A_EARLY_FINDING');

  installBrowser().use('t1');
  mark!();
  saveActiveGuestPlan(planWith('GUEST_EARLY_FINDING'));
  const guestId = getActivePlanId();
  handleMoveAuthIdentity(null);
  assert.equal(listLocalPlans({ includeArchived: true }).find((plan) => plan.id === guestId)?.owner, 'guest');
  seen('GUEST_EARLY_FINDING');
  assert.equal((localStorage.getItem(PLAN_LIBRARY_KEY) || '').includes('GUEST_EARLY_FINDING'), true);
});

test('T8: an unlabelled old plan stays visible and is not uploaded until Save', async () => {
  installBrowser().use('t1');
  localStorage.setItem(PLAN_LIBRARY_KEY, JSON.stringify([{
    id: 'legacy-untagged',
    name: 'Legacy',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    archived: false,
    readiness: 1,
    plan: planWith('LEGACY_UNTAGGED'),
  }]));
  localStorage.setItem(ACTIVE_PLAN_ID_KEY, 'legacy-untagged');
  handleMoveAuthIdentity(ACCOUNT_A);
  assert.equal(localPlansToInsert(listLocalPlans({ includeArchived: true }), [], ACCOUNT_A).length, 0);
  assert.equal(JSON.stringify(listLocalPlans({ includeArchived: true })).includes('LEGACY_UNTAGGED'), true);
  handleMoveAuthIdentity(ACCOUNT_B);
  assert.equal(localPlansToInsert(listLocalPlans({ includeArchived: true }), [], ACCOUNT_B).length, 0);
  assert.equal(JSON.stringify(listLocalPlans({ includeArchived: true })).includes('LEGACY_UNTAGGED'), true);
  handleMoveAuthIdentity(ACCOUNT_A);
  openPlanInSession('legacy-untagged');
  const saved = snapshotSessionPlanToLibrary({ claim: true });
  assert.equal(saved?.owner, ACCOUNT_A);
  assert.equal(saved?.id, 'legacy-untagged');
  const inserts = localPlansToInsert(listLocalPlans({ includeArchived: true }), [], ACCOUNT_A);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0]?.id, 'legacy-untagged');
  renameLocalPlan('legacy-untagged', 'Named by A');
  assert.equal(listLocalPlans({ includeArchived: true }).find((plan) => plan.id === 'legacy-untagged')?.owner, ACCOUNT_A);
});

test('T9: release uses the tab copy, including when there is no active id', () => {
  const browser = installBrowser();
  browser.use('t1');
  handleMoveAuthIdentity(ACCOUNT_A);
  sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify({ ...planWith('A_LABELLED'), planOwner: ACCOUNT_A }));
  localStorage.removeItem(ACTIVE_PLAN_ID_KEY);
  handleMoveAuthIdentity(null);
  assert.equal(sessionStorage.getItem(MY_MOVE_PLAN_STORAGE_KEY), null);

  browser.use('t2');
  handleMoveAuthIdentity(ACCOUNT_A);
  sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(planWith('A_UNLABELLED_AFTER_ACCOUNT')));
  localStorage.removeItem(ACTIVE_PLAN_ID_KEY);
  handleMoveAuthIdentity(null);
  assert.equal((sessionStorage.getItem(MY_MOVE_PLAN_STORAGE_KEY) || '').includes('A_UNLABELLED_AFTER_ACCOUNT'), false);

  browser.use('t3');
  handleMoveAuthIdentity(null);
  sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(planWith('GUEST_UNLABELLED')));
  localStorage.removeItem(ACTIVE_PLAN_ID_KEY);
  handleMoveAuthIdentity(null);
  assert.equal((sessionStorage.getItem(MY_MOVE_PLAN_STORAGE_KEY) || '').includes('GUEST_UNLABELLED'), true);
});

test('T10: a late write from A is dropped for guest and for B', () => {
  installBrowser().use('t1');
  handleMoveAuthIdentity(ACCOUNT_A);
  saveActiveGuestPlan(planWith('A_UNSYNCED_FINDING'));
  const id = getActivePlanId();
  assert.ok(id);
  const raw = JSON.parse(sessionStorage.getItem(MY_MOVE_PLAN_STORAGE_KEY) || 'null') as MyMovePlanState;
  handleMoveAuthIdentity(null);
  const saved = saveMyMovePlan({ ...raw, drivingMiles: 1234 });
  snapshotSessionPlanToLibrary();
  upsertLocalWithCloudId(id, 'cloud-late', ACCOUNT_A);
  assert.equal(saved, null);
  notSeen('A_UNSYNCED_FINDING');
  handleMoveAuthIdentity(ACCOUNT_B);
  notSeen('A_UNSYNCED_FINDING', ACCOUNT_B);
});

test('T11: a list for B, an insert for A, and a changed account are refused', async () => {
  installBrowser().use('t1');
  handleMoveAuthIdentity(ACCOUNT_A);
  saveActiveGuestPlan(planWith('A_UNSYNCED_FINDING'));
  mergeCloudPlansIntoLocal([{
    id: 'cloud-b',
    name: 'B',
    plan: planWith('B_ONLY_FINDING'),
    archived: false,
    created_at: '2026-12-20T00:00:00.000Z',
    updated_at: '2026-12-22T00:00:00.000Z',
  }], { listedForAccountId: ACCOUNT_B });
  assert.equal((localStorage.getItem(storageKeyFor(PLAN_LIBRARY_KEY, ACCOUNT_A)) || '').includes('B_ONLY_FINDING'), false);
  assert.equal(JSON.stringify(listLocalPlans({ includeArchived: true })).includes('B_ONLY_FINDING'), false);

  let upload: {
    cloudWriteDecision?: (sessionUserId: string | null, expectedAccountId: string | null) => { ok: boolean; error?: string };
    uploadStopped?: (expectedAccountId: string | null, currentAccountId: string | null) => boolean;
  } | null = null;
  try {
    upload = await import('./account-upload');
  } catch {
    upload = null;
  }
  assert.equal(typeof upload?.cloudWriteDecision, 'function');
  const decision = upload!.cloudWriteDecision!(ACCOUNT_B, ACCOUNT_A);
  assert.equal(decision.ok, false);
  assert.equal(decision.error, 'account_mismatch');

  const { upsertCloudMovePlanAction } = await import('@/actions/move-plans');
  const refused = await upsertCloudMovePlanAction({
    name: 'A',
    plan: planWith('A_UNSYNCED_FINDING'),
    expectedAccountId: ACCOUNT_A,
  });
  assert.equal(refused.success, false);

  let writes = 0;
  for (const _plan of [1, 2]) {
    if (upload!.uploadStopped!(ACCOUNT_A, null)) break;
    writes += 1;
  }
  assert.equal(writes, 0);
});

test('T12: a stale release cookie does not turn A\'s next save into a guest plan', () => {
  const browser = installBrowser();
  browser.use('t1');
  handleMoveAuthIdentity(ACCOUNT_A);
  document.cookie = `${ACCOUNT_PLAN_RELEASE_COOKIE}=1`;
  assert.equal(applyServerAccountPlanRelease(document.cookie, () => {
    document.cookie = `${ACCOUNT_PLAN_RELEASE_COOKIE}=; Path=/; Max-Age=0`;
  }), true);
  handleMoveAuthIdentity(ACCOUNT_A);
  saveActiveGuestPlan(planWith('A_AFTER_REPLAY'));
  assert.equal((localStorage.getItem(PLAN_LIBRARY_KEY) || '').includes('A_AFTER_REPLAY'), false);
  assert.equal((localStorage.getItem(storageKeyFor(PLAN_LIBRARY_KEY, ACCOUNT_A)) || '').includes('A_AFTER_REPLAY'), true);
  assert.equal(listLocalPlans({ includeArchived: true }).find((plan) => plan.plan.quoteChecks?.[0]?.findingTitles[0] === 'A_AFTER_REPLAY')?.owner, ACCOUNT_A);
});

test('the plan event does not loop when a screen reads the plan again', () => {
  const browser = installBrowser();
  browser.use('t1');
  browser.resetEvents();
  handleMoveAuthIdentity(null);
  saveActiveGuestPlan(planWith('GUEST_LOOP'));
  assert.ok(browser.planEvents > 0);
  assert.ok(browser.planEvents < 10);
  browser.resetEvents();
  handleMoveAuthIdentity(ACCOUNT_A);
  saveActiveGuestPlan(planWith('A_LOOP'));
  handleMoveAuthIdentity(null);
  assert.ok(browser.planEvents < 10);
  notSeen('A_LOOP');
});

test('T13: a plan saved before the provider mounts belongs to A, not guest or B', async () => {
  installBrowser().use('fresh');
  const owner = await import('./plan-owner');
  const arm = owner.armIdentityCheckIfUnchecked;
  if (typeof arm === 'function') arm();
  saveActiveGuestPlan(planWith('A_BEFORE_PROVIDER'));
  handleMoveAuthIdentity(ACCOUNT_A);
  const row = listLocalPlans({ includeArchived: true }).find((plan) =>
    JSON.stringify(plan).includes('A_BEFORE_PROVIDER'));
  assert.equal(row?.owner, ACCOUNT_A);
  seen('A_BEFORE_PROVIDER');
  handleMoveAuthIdentity(null);
  notSeen('A_BEFORE_PROVIDER');
  handleMoveAuthIdentity(ACCOUNT_B);
  notSeen('A_BEFORE_PROVIDER', ACCOUNT_B);
  const deferred = fs.readFileSync(path.join('components', 'performance', 'deferred-save-my-move.tsx'), 'utf8');
  assert.equal(deferred.includes('armIdentityCheckIfUnchecked'), true);
  assert.equal(deferred.includes('useLayoutEffect'), true);
  assert.equal(deferred.includes('@/lib/supabase'), false);
});

test('T14: dashboard data follows A, then signed out, then B, then A', async () => {
  type ChoiceInput = {
    dataUserId: string | null;
    userId: string | null;
    demo: boolean;
    retryToken: number;
    initialDataUserId: string | null;
    previousUserId: string | null | undefined;
  };
  type Choice = { showUserId: string | null; skipFetch: boolean; clearSelection: boolean };
  function oldDashboardDataChoice(input: ChoiceInput): Choice {
    return {
      showUserId: input.dataUserId,
      skipFetch: input.retryToken === 0 && input.initialDataUserId != null,
      clearSelection: false,
    };
  }
  let choose = oldDashboardDataChoice;
  try {
    const viewer = await import('@/lib/save-my-move/dashboard-viewer');
    if (typeof viewer.dashboardDataChoice === 'function') choose = viewer.dashboardDataChoice;
  } catch {
    choose = oldDashboardDataChoice;
  }

  const first = choose({
    dataUserId: ACCOUNT_A,
    userId: ACCOUNT_A,
    demo: false,
    retryToken: 0,
    initialDataUserId: ACCOUNT_A,
    previousUserId: null,
  });
  assert.equal(first.showUserId, ACCOUNT_A);
  assert.equal(first.skipFetch, true);
  assert.equal(first.clearSelection, false);

  const signedOut = choose({
    dataUserId: ACCOUNT_A,
    userId: null,
    demo: false,
    retryToken: 0,
    initialDataUserId: ACCOUNT_A,
    previousUserId: ACCOUNT_A,
  });
  assert.equal(signedOut.showUserId, null);
  assert.equal(signedOut.clearSelection, true);

  const toB = choose({
    dataUserId: ACCOUNT_A,
    userId: ACCOUNT_B,
    demo: false,
    retryToken: 0,
    initialDataUserId: ACCOUNT_A,
    previousUserId: ACCOUNT_A,
  });
  assert.equal(toB.showUserId, null);
  assert.equal(toB.skipFetch, false);
  assert.equal(toB.clearSelection, true);
  const loadedB = choose({
    dataUserId: ACCOUNT_B,
    userId: ACCOUNT_B,
    demo: false,
    retryToken: 0,
    initialDataUserId: ACCOUNT_A,
    previousUserId: ACCOUNT_B,
  });
  assert.equal(loadedB.showUserId, ACCOUNT_B);
  assert.equal(loadedB.skipFetch, true);

  const backToA = choose({
    dataUserId: ACCOUNT_B,
    userId: ACCOUNT_A,
    demo: false,
    retryToken: 0,
    initialDataUserId: ACCOUNT_A,
    previousUserId: ACCOUNT_B,
  });
  assert.equal(backToA.showUserId, null);
  assert.equal(backToA.skipFetch, false);
  const reloadedA = choose({
    dataUserId: ACCOUNT_A,
    userId: ACCOUNT_A,
    demo: false,
    retryToken: 0,
    initialDataUserId: ACCOUNT_A,
    previousUserId: ACCOUNT_A,
  });
  assert.equal(reloadedA.showUserId, ACCOUNT_A);

  const demo = choose({
    dataUserId: 'demo-user',
    userId: ACCOUNT_A,
    demo: true,
    retryToken: 0,
    initialDataUserId: null,
    previousUserId: null,
  });
  assert.equal(demo.showUserId, 'demo-user');

  const dashboard = fs.readFileSync(path.join('components', 'save-my-move', 'my-move-dashboard.tsx'), 'utf8');
  assert.equal(dashboard.includes('dashboardDataChoice'), true);
  assert.equal(dashboard.includes('MOVE_VIEWER_EVENT'), true);
  assert.equal(/if\s*\(\s*!user\s*\)\s*\{[^}]*setData\(\s*null\s*\)/s.test(dashboard), false);
});

test('T15: a welcome-bar answer for A that arrives after sign-out is dropped', async () => {
  installBrowser().use('t15');
  handleMoveAuthIdentity(ACCOUNT_A);
  const savedBeforeRequest = activeAccountPartition();
  handleMoveAuthIdentity(null);
  const upload = await import('./account-upload');
  const applies = typeof upload.welcomeCloudListApplies === 'function'
    ? upload.welcomeCloudListApplies
    : (accountId: string | null) => cloudListMatchesTab(savedBeforeRequest, accountId);
  assert.equal(applies(ACCOUNT_A), false);
  const source = fs.readFileSync(path.join('components', 'home', 'home-welcome-back-bar.tsx'), 'utf8');
  const thenAt = source.indexOf('.then(');
  const catchAt = source.indexOf('.catch(', thenAt);
  const arrived = source.slice(thenAt, catchAt);
  assert.equal(arrived.includes('tabAccountId'), false);
  assert.equal(arrived.includes('welcomeCloudListApplies') || arrived.includes('activeAccountPartition()'), true);
});
