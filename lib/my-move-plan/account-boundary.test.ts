import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyExternalAuthStorageEvent,
  applyServerAccountPlanRelease,
  handleMoveAuthIdentity,
} from './account-tab';
import { ensureActivePlanInSession, saveActiveGuestPlan } from './active-plan';
import { getActivePlanId, listLocalPlans, mergeCloudPlansIntoLocal, openPlanInSession, snapshotSessionPlanToLibrary } from './plan-library';
import { localPlansToInsert } from './plan-sync';
import { ACCOUNT_PLAN_RELEASE_COOKIE } from '@/lib/save-my-move/account-plan-release-cookie';
import { EMPTY_PLAN_STATE, type MyMovePlanState } from './types';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';
const A_FINDING = 'A-only deposit finding';
const GUEST_FINDING = 'Guest own unsaved finding';

function installStorage() {
  installTabbedStorage().use('only');
}

function installTabbedStorage() {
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
          removeEventListener() {},
          dispatchEvent(event: { type?: string }) {
            if (event?.type === 'mth-my-move-plan') {
              planEvents += 1;
              if (planEvents > 40) throw new Error('plan event loop');
            }
            for (const fn of listeners.get(event?.type ?? '') ?? []) fn();
            return true;
          },
        },
        configurable: true,
      });
    },
  };
  browser.use('only');
  return browser;
}

function quoteCheck(finding: string) {
  return {
    id: `qc-${finding.length}`,
    savedAt: '2026-12-23T00:00:00.000Z',
    estimateTypeLabel: 'Binding',
    summaryHeadline: 'Deposit needs a closer look',
    findingTitles: [finding],
    toolPath: '/tools/move-quote-check',
  };
}

function screenText(): string {
  return JSON.stringify(ensureActivePlanInSession());
}

function savedMovePlanRows() {
  return localPlansToInsert(listLocalPlans({ includeArchived: true }), []).map((plan) => ({
    name: plan.name,
    plan: { ...plan.plan, devicePlanId: plan.id },
    archived: plan.archived,
  }));
}

function openAccountPlan(accountId: string, cloudId: string, finding: string) {
  handleMoveAuthIdentity(accountId);
  mergeCloudPlansIntoLocal([
    {
      id: cloudId,
      name: 'Account plan',
      plan: {
        ...EMPTY_PLAN_STATE,
        quoteChecks: [quoteCheck(finding)],
      } as MyMovePlanState,
      archived: false,
      created_at: '2026-12-20T00:00:00.000Z',
      updated_at: '2026-12-22T00:00:00.000Z',
    },
  ]);
  const record = listLocalPlans({ includeArchived: true }).find((plan) => plan.cloudId === cloudId);
  assert.ok(record);
  openPlanInSession(record.id);
  assert.equal(screenText().includes(finding), true);
}

test('one tab does not keep or upload an account plan after sign-out', () => {
  installStorage();
  openAccountPlan(ACCOUNT_A, 'cloud-a', A_FINDING);

  handleMoveAuthIdentity(null);
  assert.equal(screenText().includes(A_FINDING), false);
  assert.equal(ensureActivePlanInSession(), null);
  assert.equal(snapshotSessionPlanToLibrary(), null);
  assert.equal(JSON.stringify(listLocalPlans({ includeArchived: true })).includes(A_FINDING), false);
  assert.equal(JSON.stringify(savedMovePlanRows()).includes(A_FINDING), false);

  handleMoveAuthIdentity(ACCOUNT_B);
  assert.equal(screenText().includes(A_FINDING), false);
  assert.equal(JSON.stringify(listLocalPlans({ includeArchived: true })).includes(A_FINDING), false);
  assert.equal(JSON.stringify(savedMovePlanRows()).includes(A_FINDING), false);
});

test('a guest plan stays after the same tab signs in', () => {
  installStorage();
  handleMoveAuthIdentity(null);
  saveActiveGuestPlan({
    ...EMPTY_PLAN_STATE,
    quoteChecks: [quoteCheck(GUEST_FINDING)],
  });
  const guestId = getActivePlanId();
  assert.ok(guestId);

  handleMoveAuthIdentity(ACCOUNT_A);
  assert.equal(getActivePlanId(), guestId);
  assert.equal(screenText().includes(GUEST_FINDING), true);
  assert.equal(JSON.stringify(listLocalPlans({ includeArchived: true })).includes(GUEST_FINDING), true);
  assert.equal(JSON.stringify(savedMovePlanRows()).includes(A_FINDING), false);
});

test('switching accounts on the same tab drops the previous account plan', () => {
  installStorage();
  openAccountPlan(ACCOUNT_A, 'cloud-a', A_FINDING);
  handleMoveAuthIdentity(ACCOUNT_B);
  assert.equal(screenText().includes(A_FINDING), false);
  assert.equal(JSON.stringify(savedMovePlanRows()).includes(A_FINDING), false);
  assert.equal(snapshotSessionPlanToLibrary(), null);
});

test('T1: tab 2 reports refresh and a third tab do not keep A after sign-out', () => {
  const browser = installTabbedStorage();
  browser.use('t1');
  openAccountPlan(ACCOUNT_A, 'cloud-a', A_FINDING);
  browser.use('t2');
  handleMoveAuthIdentity(ACCOUNT_A);
  const record = listLocalPlans({ includeArchived: true }).find((plan) => plan.cloudId === 'cloud-a');
  assert.ok(record);
  openPlanInSession(record.id);
  browser.use('t1');
  handleMoveAuthIdentity(null);
  browser.use('t2');
  handleMoveAuthIdentity(null);
  handleMoveAuthIdentity(ACCOUNT_B);
  assert.equal(snapshotSessionPlanToLibrary(), null);
  assert.equal(screenText().includes(A_FINDING), false);
  assert.equal(JSON.stringify(localPlansToInsert(listLocalPlans({ includeArchived: true }), [], ACCOUNT_B)).includes(A_FINDING), false);
  browser.use('t3');
  handleMoveAuthIdentity(null);
  assert.equal(screenText().includes(A_FINDING), false);
  assert.equal(JSON.stringify(listLocalPlans({ includeArchived: true })).includes(A_FINDING), false);
  assert.equal(JSON.stringify(localPlansToInsert(listLocalPlans({ includeArchived: true }), [])).includes(A_FINDING), false);
});

test('T2: each tab clears its own copy after the release cookie is consumed', () => {
  const browser = installTabbedStorage();
  browser.use('t1');
  openAccountPlan(ACCOUNT_A, 'cloud-a', A_FINDING);
  browser.use('t2');
  handleMoveAuthIdentity(ACCOUNT_A);
  const record = listLocalPlans({ includeArchived: true }).find((plan) => plan.cloudId === 'cloud-a');
  assert.ok(record);
  openPlanInSession(record.id);
  browser.cookies.set(ACCOUNT_PLAN_RELEASE_COOKIE, '1');
  browser.use('t1');
  assert.equal(applyServerAccountPlanRelease(browser.cookieHeader(), () => {
    browser.cookies.delete(ACCOUNT_PLAN_RELEASE_COOKIE);
  }), true);
  handleMoveAuthIdentity(null);
  assert.equal(screenText().includes(A_FINDING), false);
  browser.use('t2');
  assert.equal(applyServerAccountPlanRelease(browser.cookieHeader(), () => {
    browser.cookies.delete(ACCOUNT_PLAN_RELEASE_COOKIE);
  }), false);
  handleMoveAuthIdentity(null);
  assert.equal(screenText().includes(A_FINDING), false);
  assert.equal(JSON.stringify(ensureActivePlanInSession()).includes(A_FINDING), false);
});

test('another tab removing the auth token clears the account plan', () => {
  installStorage();
  openAccountPlan(ACCOUNT_A, 'cloud-a', A_FINDING);
  assert.equal(applyExternalAuthStorageEvent('sb-project-auth-token', null), true);
  assert.equal(screenText().includes(A_FINDING), false);
  assert.equal(applyExternalAuthStorageEvent('sb-project-auth-token', 'next-session'), false);
  assert.equal(applyExternalAuthStorageEvent('unrelated', null), false);
  assert.equal(applyExternalAuthStorageEvent(null, null), false);
});

test('a cloud row without quote checks does not erase the device checks', () => {
  installStorage();
  openAccountPlan(ACCOUNT_A, 'cloud-a', A_FINDING);
  mergeCloudPlansIntoLocal([
    {
      id: 'cloud-a',
      name: 'Account plan',
      plan: {
        ...EMPTY_PLAN_STATE,
        fromPlace: EMPTY_PLAN_STATE.fromPlace,
      },
      archived: false,
      created_at: '2026-12-20T00:00:00.000Z',
      updated_at: '2026-12-23T00:00:00.000Z',
    },
  ]);
  const record = listLocalPlans({ includeArchived: true }).find((plan) => plan.cloudId === 'cloud-a');
  assert.equal(record?.plan.quoteChecks?.[0]?.findingTitles[0], A_FINDING);
});
