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
  const local = new Map<string, string>();
  const session = new Map<string, string>();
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
  Object.defineProperty(globalThis, 'localStorage', { value: make(local), configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: make(session), configurable: true });
  Object.defineProperty(globalThis, 'window', {
    value: { dispatchEvent: () => true },
    configurable: true,
  });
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

test('a server sign-out cookie and another tab sign-out clear the account plan', () => {
  installStorage();
  openAccountPlan(ACCOUNT_A, 'cloud-a', A_FINDING);
  let cookie = `${ACCOUNT_PLAN_RELEASE_COOKIE}=1`;
  assert.equal(applyServerAccountPlanRelease(cookie, () => {
    cookie = '';
  }), true);
  assert.equal(cookie, '');
  assert.equal(screenText().includes(A_FINDING), false);
  assert.equal(JSON.stringify(listLocalPlans({ includeArchived: true })).includes(A_FINDING), false);

  openAccountPlan(ACCOUNT_A, 'cloud-a', A_FINDING);
  assert.equal(applyExternalAuthStorageEvent('sb-project-auth-token', null), true);
  assert.equal(screenText().includes(A_FINDING), false);
  assert.equal(applyExternalAuthStorageEvent('sb-project-auth-token', 'next-session'), false);
  assert.equal(applyExternalAuthStorageEvent('unrelated', null), false);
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
