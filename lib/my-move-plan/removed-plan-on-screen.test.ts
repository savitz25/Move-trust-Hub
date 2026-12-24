/**
 * A plan left on screen after its tab copy is removed.
 * N16 to N25 call the real plan code. Names match addendum 2.
 * The simulated wizard keeps the removed plan in memory and saves that memory.
 * A separate screen clears only when the product sends the viewer event.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyExternalAuthStorageEvent, handleMoveAuthIdentity } from './account-tab';
import { saveActiveGuestPlan } from './active-plan';
import * as active from './active-plan';
import * as bridge from './calculator-bridge';
import {
  ACTIVE_PLAN_ID_KEY,
  PLAN_LIBRARY_KEY,
  listLocalPlans,
  snapshotSessionPlanToLibrary,
  upsertActivePlanFromState,
} from './plan-library';
import { IDENTITY_CHECKED_KEY, markIdentityCheckPending } from './plan-owner';
import { localPlansToInsert } from './plan-sync';
import { loadMyMovePlan, MOVE_VIEWER_EVENT, readTabCopyId, saveMyMovePlan } from './storage';
import { EMPTY_PLAN_STATE, MY_MOVE_PLAN_STORAGE_KEY, type MyMovePlanState } from './types';
import { ACTIVE_PARTITION_KEY, storageKeyFor } from '@/lib/save-my-move/device-partition';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';

type Listeners = Map<string, Set<() => void>>;

function installBrowser() {
  const local = new Map<string, string>();
  const session = new Map<string, string>();
  const listeners: Listeners = new Map();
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
  const windowValue = {
    addEventListener(type: string, fn: () => void) {
      const set = listeners.get(type) ?? new Set<() => void>();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(event: { type?: string }) {
      const type = event?.type ?? '';
      for (const fn of [...(listeners.get(type) ?? [])]) fn();
      return true;
    },
    location: { search: '', hash: '' },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: make(local), configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: make(session), configurable: true });
  Object.defineProperty(globalThis, 'window', { value: windowValue, configurable: true });
}

function hasMarker(value: unknown, marker: string): boolean {
  return JSON.stringify(value ?? '').includes(marker);
}

function planOf(routeMarker: string, inventoryMarker: string): MyMovePlanState {
  return {
    ...EMPTY_PLAN_STATE,
    step: 'report',
    fromPlace: { label: routeMarker, city: routeMarker, stateCode: 'NJ' },
    toPlace: { label: 'Miami, FL', city: 'Miami', stateCode: 'FL' },
    drivingMiles: 1200,
    inventory: [{ id: inventoryMarker, name: inventoryMarker, volume: 3, quantity: 2 }],
    quoteChecks: [],
    updatedAt: '2026-12-24T12:00:00.000Z',
  } as unknown as MyMovePlanState;
}

function queuedFor(accountId: string | null, marker: string) {
  return localPlansToInsert(listLocalPlans({ includeArchived: true }), [], accountId).filter((row) =>
    hasMarker(row, marker),
  );
}

function rowsWith(marker: string) {
  const keys = [
    PLAN_LIBRARY_KEY,
    storageKeyFor(PLAN_LIBRARY_KEY, ACCOUNT_A),
    storageKeyFor(PLAN_LIBRARY_KEY, ACCOUNT_B),
  ];
  const rows: Array<{ id?: string; owner?: string | null }> = [];
  for (const key of keys) {
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) rows.push(...parsed.filter((row) => hasMarker(row, marker)));
  }
  return rows;
}

/** Id of the removed copy, used only while the screen still shows that copy. */
let heldCopy: { id: string | null; route: string; item: string } | null = null;

function copyIdForScreen(state: MyMovePlanState): string | null {
  if (!heldCopy?.id) return null;
  const text = JSON.stringify(state ?? '');
  if (text.includes(heldCopy.route) || text.includes(heldCopy.item)) return heldCopy.id;
  return null;
}

/** The wizard autosave, Save button, and Open full calculator all do this. */
function wizardSave(state: MyMovePlanState) {
  const snap: MyMovePlanState = { ...state };
  delete snap.planOwner;
  const expectedCopyId = copyIdForScreen(snap);
  const record = upsertActivePlanFromState(snap, { expectedCopyId });
  if (record) saveMyMovePlan(snap, { owner: record.owner ?? null, expectedCopyId });
  if (record && expectedCopyId == null) heldCopy = null;
  return record;
}

function automaticCalculatorSave(opts: {
  inventory: Array<{ id: string; name: string; volume: number; quantity: number }>;
  movePreset?: null;
  step?: 'inventory' | 'report';
}): boolean {
  const fn = (bridge as { commitAutomaticCalculatorInventory?: (value: typeof opts) => boolean })
    .commitAutomaticCalculatorInventory;
  if (typeof fn === 'function') return fn(opts);
  if (!opts.inventory?.length) return false;
  bridge.pushCalculatorInventoryIntoPlan(opts);
  return true;
}

function screenOnReturn(screen: MyMovePlanState): 'clear' | 'keep' | MyMovePlanState {
  const fn = (active as { planShownOnReturn?: (value: MyMovePlanState | null, copyId?: string | null) => 'clear' | 'keep' | MyMovePlanState })
    .planShownOnReturn;
  if (typeof fn === 'function') return fn(screen, copyIdForScreen(screen));
  const saved = active.ensureActivePlanInSession();
  if (!saved?.inventory?.length && !saved?.step) return 'keep';
  return saved;
}

function seedCloudA() {
  const other = planOf('CLOUD_ONLY_ROUTE', 'CLOUD_ONLY_ITEM');
  localStorage.setItem(
    storageKeyFor(PLAN_LIBRARY_KEY, ACCOUNT_A),
    JSON.stringify([
      {
        id: 'account:cloud-a',
        cloudId: 'cloud-a',
        owner: ACCOUNT_A,
        name: 'A',
        createdAt: other.updatedAt,
        updatedAt: '2026-12-22T00:00:00.000Z',
        archived: false,
        readiness: 20,
        plan: other,
      },
    ]),
  );
}

/** Unlabelled tab, no current plan id, partition already A. Screen listens; memory does not. */
function holdUnlabelled(routeMarker: string, inventoryMarker: string) {
  installBrowser();
  sessionStorage.setItem(IDENTITY_CHECKED_KEY, '1');
  sessionStorage.setItem(ACTIVE_PARTITION_KEY, ACCOUNT_A);
  seedCloudA();
  const plan = planOf(routeMarker, inventoryMarker);
  sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(plan));
  heldCopy = { id: readTabCopyId(), route: routeMarker, item: inventoryMarker };
  localStorage.removeItem(ACTIVE_PLAN_ID_KEY);
  const screen = { current: { ...plan, inventory: [...plan.inventory] } };
  const memory = { current: { ...plan, inventory: [...plan.inventory] } };
  window.addEventListener(MOVE_VIEWER_EVENT, () => {
    screen.current = { ...EMPTY_PLAN_STATE };
  });
  markIdentityCheckPending();
  handleMoveAuthIdentity(ACCOUNT_A);
  markIdentityCheckPending();
  return { screen, memory };
}

function endAndOpenAsB(next: string | null) {
  handleMoveAuthIdentity(next);
  handleMoveAuthIdentity(ACCOUNT_B);
  snapshotSessionPlanToLibrary();
}

function assertNothingOfA(routeMarker: string, inventoryMarker: string) {
  for (const marker of [routeMarker, inventoryMarker]) {
    assert.equal(queuedFor(ACCOUNT_B, marker).length, 0, `queued ${marker}`);
    assert.equal(rowsWith(marker).some((row) => row.owner === 'guest'), false, `guest ${marker}`);
    assert.equal(rowsWith(marker).some((row) => row.owner === ACCOUNT_B), false, `B ${marker}`);
  }
}

function assertScreenEmpty(screen: { current: MyMovePlanState }, routeMarker: string, inventoryMarker: string) {
  assert.equal(hasMarker(screen.current, routeMarker), false, 'screen route');
  assert.equal(hasMarker(screen.current, inventoryMarker), false, 'screen inventory');
}

test('N16: unlabelled copy, step click during the check, ends signed out', () => {
  const route = 'N16_ROUTE';
  const item = 'N16_ITEM';
  const { screen, memory } = holdUnlabelled(route, item);
  assertScreenEmpty(screen, route, item);
  memory.current = { ...memory.current, step: 'shortlist' };
  wizardSave(memory.current);
  endAndOpenAsB(null);
  assertNothingOfA(route, item);
  assert.equal(loadMyMovePlan() == null || !hasMarker(loadMyMovePlan(), route), true);
});

test('N17: unlabelled copy, step click during the check, ends as B', () => {
  const route = 'N17_ROUTE';
  const item = 'N17_ITEM';
  const { screen, memory } = holdUnlabelled(route, item);
  assertScreenEmpty(screen, route, item);
  memory.current = { ...memory.current, step: 'inventory' };
  wizardSave(memory.current);
  endAndOpenAsB(ACCOUNT_B);
  assertNothingOfA(route, item);
});

test('N18: unlabelled copy, step click during the check, ends as A', () => {
  const route = 'N18_ROUTE';
  const item = 'N18_ITEM';
  const { screen, memory } = holdUnlabelled(route, item);
  assertScreenEmpty(screen, route, item);
  memory.current = { ...memory.current, step: 'shortlist' };
  wizardSave(memory.current);
  handleMoveAuthIdentity(ACCOUNT_A);
  assert.equal(rowsWith(route).some((row) => row.owner === ACCOUNT_A), false, 'click labelled A');
  assert.equal(rowsWith(item).some((row) => row.owner === ACCOUNT_A), false, 'item labelled A');
  assert.equal(queuedFor(ACCOUNT_B, route).length, 0);
});

function edited(memory: MyMovePlanState, marker: string): MyMovePlanState {
  return {
    ...memory,
    quoteChecks: [
      {
        id: `edit-${marker}`,
        savedAt: '2026-12-24T13:00:00.000Z',
        estimateTypeLabel: 'Binding',
        summaryHeadline: 'Edit',
        findingTitles: [`${marker}_EDIT`],
        toolPath: '/tools/move-quote-check',
      },
    ],
  };
}

function runEdit(kind: 'edit' | 'button' | 'calculator', next: string | null, route: string, item: string) {
  const { screen, memory } = holdUnlabelled(route, item);
  assertScreenEmpty(screen, route, item);
  const nextPlan = kind === 'edit' ? edited(memory.current, route) : memory.current;
  if (kind === 'calculator') {
    const record = wizardSave(nextPlan);
    if (record) bridge.seedCalculatorFromPlan({ loadFromShare() {} });
  } else {
    wizardSave(nextPlan);
  }
  endAndOpenAsB(next);
  assertNothingOfA(route, item);
}

test('N19: real edit, ends signed out', () => {
  runEdit('edit', null, 'N19_EDIT_OUT_ROUTE', 'N19_EDIT_OUT_ITEM');
});

test('N19: real edit, ends as B', () => {
  runEdit('edit', ACCOUNT_B, 'N19_EDIT_B_ROUTE', 'N19_EDIT_B_ITEM');
});

test('N19: save button, ends signed out', () => {
  runEdit('button', null, 'N19_BUTTON_OUT_ROUTE', 'N19_BUTTON_OUT_ITEM');
});

test('N19: save button, ends as B', () => {
  runEdit('button', ACCOUNT_B, 'N19_BUTTON_B_ROUTE', 'N19_BUTTON_B_ITEM');
});

test('N19: open full calculator, ends signed out', () => {
  runEdit('calculator', null, 'N19_CALC_OUT_ROUTE', 'N19_CALC_OUT_ITEM');
});

test('N19: open full calculator, ends as B', () => {
  runEdit('calculator', ACCOUNT_B, 'N19_CALC_B_ROUTE', 'N19_CALC_B_ITEM');
});

function runNewRoute(next: string | null, route: string, item: string, fresh: string) {
  const { screen, memory } = holdUnlabelled(route, item);
  const empty = !hasMarker(screen.current, route);
  const typed = (
    empty
      ? {
          ...EMPTY_PLAN_STATE,
          step: 'route' as const,
          fromPlace: { label: fresh, city: 'X', stateCode: 'NJ' },
          updatedAt: '2026-12-24T14:00:00.000Z',
        }
      : { ...memory.current, fromPlace: { label: fresh, city: 'X', stateCode: 'NJ' } }
  ) as unknown as MyMovePlanState;
  wizardSave(typed);
  handleMoveAuthIdentity(next);
  const owned = rowsWith(fresh);
  assert.equal(owned.length, 1, 'new plan saved');
  assert.equal(owned[0]?.owner ?? null, next ?? 'guest');
  assert.equal(hasMarker(owned[0], route), false, 'no old route');
  assert.equal(hasMarker(owned[0], item), false, 'no old inventory');
  assert.equal(queuedFor(ACCOUNT_B, route).length, 0);
  assert.equal(queuedFor(ACCOUNT_B, item).length, 0);
}

test('N20: new route during the check, ends signed out', () => {
  runNewRoute(null, 'N20_OUT_ROUTE', 'N20_OUT_ITEM', 'N20_FRESH_OUT');
});

test('N20: new route during the check, ends as B', () => {
  runNewRoute(ACCOUNT_B, 'N20_B_ROUTE', 'N20_B_ITEM', 'N20_FRESH_B');
});

test('N20: new route during the check, ends as A', () => {
  runNewRoute(ACCOUNT_A, 'N20_A_ROUTE', 'N20_A_ITEM', 'N20_FRESH_A');
});

function runCalculatorRemoval(next: string | null, route: string, item: string) {
  installBrowser();
  sessionStorage.setItem(IDENTITY_CHECKED_KEY, '1');
  sessionStorage.setItem(ACTIVE_PARTITION_KEY, ACCOUNT_A);
  seedCloudA();
  const plan = planOf(route, item);
  sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(plan));
  localStorage.removeItem(ACTIVE_PLAN_ID_KEY);
  const seeded = bridge.seedCalculatorFromPlan({ loadFromShare() {} });
  assert.equal(seeded, true);
  markIdentityCheckPending();
  handleMoveAuthIdentity(ACCOUNT_A);
  markIdentityCheckPending();
  const saved = automaticCalculatorSave({
    inventory: plan.inventory.map((row) => ({
      id: row.id,
      name: row.name,
      volume: row.volume,
      quantity: row.quantity,
    })),
    movePreset: null,
    step: 'report',
  });
  assert.equal(saved, false);
  endAndOpenAsB(next);
  assertNothingOfA(route, item);
}

test('N21: calculator filled from an unlabelled plan, automatic save, ends signed out', () => {
  runCalculatorRemoval(null, 'N21_OUT_ROUTE', 'N21_OUT_ITEM');
});

test('N21: calculator filled from an unlabelled plan, automatic save, ends as B', () => {
  runCalculatorRemoval(ACCOUNT_B, 'N21_B_ROUTE', 'N21_B_ITEM');
});

test('N22: leftover calculator list is not saved into B', () => {
  installBrowser();
  sessionStorage.setItem(IDENTITY_CHECKED_KEY, '1');
  handleMoveAuthIdentity(ACCOUNT_A);
  const leftover = [{ id: 'N22_A_ITEM', name: 'N22_A_ITEM', volume: 4, quantity: 1 }];
  handleMoveAuthIdentity(null);
  const bPlan = {
    ...EMPTY_PLAN_STATE,
    step: 'report' as const,
    fromPlace: { label: 'N22_B_ROUTE', city: 'N22_B_ROUTE', stateCode: 'TX' },
    inventory: [],
    updatedAt: '2026-12-24T15:00:00.000Z',
  } as unknown as MyMovePlanState;
  handleMoveAuthIdentity(ACCOUNT_B);
  saveActiveGuestPlan({ ...bPlan, planOwner: ACCOUNT_B });
  const before = JSON.stringify(loadMyMovePlan());
  const seeded = bridge.seedCalculatorFromPlan({ loadFromShare() {} });
  assert.equal(seeded, false);
  const saved = automaticCalculatorSave({ inventory: leftover, movePreset: null, step: 'report' });
  assert.equal(saved, false);
  assert.equal(hasMarker(loadMyMovePlan(), 'N22_A_ITEM'), false);
  assert.equal(queuedFor(ACCOUNT_B, 'N22_A_ITEM').length, 0);
  assert.equal(hasMarker(before, 'N22_A_ITEM'), false);
});

test('N23: page returns from the back/forward cache after its copy was removed', () => {
  const route = 'N23_ROUTE';
  const item = 'N23_ITEM';
  const { memory } = holdUnlabelled(route, item);
  const shown = screenOnReturn(memory.current);
  assert.equal(shown, 'clear');
  const record = wizardSave(memory.current);
  assert.equal(record, null);
  endAndOpenAsB(null);
  assertNothingOfA(route, item);
});

test('N24: two quick sign-in events with a click between them', () => {
  const route = 'N24_ROUTE';
  const item = 'N24_ITEM';
  const { screen, memory } = holdUnlabelled(route, item);
  assertScreenEmpty(screen, route, item);
  memory.current = { ...memory.current, step: 'shortlist' };
  wizardSave(memory.current);
  handleMoveAuthIdentity(null);
  handleMoveAuthIdentity(ACCOUNT_B);
  snapshotSessionPlanToLibrary();
  assertNothingOfA(route, item);
});

test('N25: labelled A confirmed as A stays on screen', () => {
  installBrowser();
  sessionStorage.setItem(IDENTITY_CHECKED_KEY, '1');
  sessionStorage.setItem(ACTIVE_PARTITION_KEY, ACCOUNT_A);
  const plan = { ...planOf('N25_STAY_ROUTE', 'N25_STAY_ITEM'), planOwner: ACCOUNT_A };
  sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(plan));
  const screen: { current: MyMovePlanState } = { current: { ...plan } };
  window.addEventListener(MOVE_VIEWER_EVENT, () => {
    screen.current = { ...EMPTY_PLAN_STATE };
  });
  markIdentityCheckPending();
  handleMoveAuthIdentity(ACCOUNT_A);
  assert.equal(hasMarker(screen.current, 'N25_STAY_ROUTE'), true);
  assert.equal(loadMyMovePlan()?.planOwner, ACCOUNT_A);
});

test('N25: sign-out in another tab then click', () => {
  installBrowser();
  sessionStorage.setItem(IDENTITY_CHECKED_KEY, '1');
  sessionStorage.setItem(ACTIVE_PARTITION_KEY, ACCOUNT_A);
  const plan = { ...planOf('N25_SIGNOUT_ROUTE', 'N25_SIGNOUT_ITEM'), planOwner: ACCOUNT_A };
  sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(plan));
  seedCloudA();
  const screen: { current: MyMovePlanState } = { current: { ...plan } };
  window.addEventListener(MOVE_VIEWER_EVENT, () => {
    screen.current = { ...EMPTY_PLAN_STATE };
  });
  assert.equal(applyExternalAuthStorageEvent('sb-127-auth-token', null), true);
  assert.equal(hasMarker(screen.current, 'N25_SIGNOUT_ROUTE'), false);
  wizardSave(screen.current);
  handleMoveAuthIdentity(ACCOUNT_B);
  snapshotSessionPlanToLibrary();
  assert.equal(queuedFor(ACCOUNT_B, 'N25_SIGNOUT_ROUTE').length, 0);
  assert.equal(queuedFor(ACCOUNT_B, 'N25_SIGNOUT_ITEM').length, 0);
});

function runFresh(next: string | null, marker: string) {
  installBrowser();
  markIdentityCheckPending();
  const plan = planOf(marker, `${marker}_ITEM`);
  wizardSave(plan);
  handleMoveAuthIdentity(next);
  const owned = rowsWith(marker);
  assert.equal(owned.length >= 1, true);
  assert.equal(owned.some((row) => (row.owner ?? null) === (next ?? 'guest')), true);
}

test('N25: new work in an empty wizard, ends signed out', () => {
  runFresh(null, 'N25_FRESH_OUT');
});

test('N25: new work in an empty wizard, ends as B', () => {
  runFresh(ACCOUNT_B, 'N25_FRESH_B');
});

test('N25: new work in an empty wizard, ends as A', () => {
  runFresh(ACCOUNT_A, 'N25_FRESH_A');
});

test('N25: unsaved typing survives focus', () => {
  installBrowser();
  sessionStorage.setItem(IDENTITY_CHECKED_KEY, '1');
  const typed = {
    ...EMPTY_PLAN_STATE,
    step: 'route' as const,
    fromPlace: { label: 'N25_TYPED_CITY', city: 'N25_TYPED_CITY', stateCode: 'ME' },
  } as unknown as MyMovePlanState;
  const shown = screenOnReturn(typed);
  assert.notEqual(shown, 'clear');
  const kept = shown === 'keep' ? typed : shown;
  assert.equal(hasMarker(kept, 'N25_TYPED_CITY'), true);
});

test('N25: calculator changes the person made still save', () => {
  installBrowser();
  sessionStorage.setItem(IDENTITY_CHECKED_KEY, '1');
  handleMoveAuthIdentity(ACCOUNT_B);
  saveActiveGuestPlan(planOf('N25_OWN_ROUTE', 'N25_OWN_OLD'));
  bridge.pushCalculatorInventoryIntoPlan({
    inventory: [{ id: 'N25_LAMP', name: 'N25_LAMP', volume: 2, quantity: 1 }],
    movePreset: null,
    step: 'report',
  });
  assert.equal(hasMarker(loadMyMovePlan(), 'N25_LAMP'), true);
});

test('N25: an unlabelled saved plan stays listed on the device', () => {
  installBrowser();
  sessionStorage.setItem(IDENTITY_CHECKED_KEY, '1');
  const plan = planOf('N25_LIST_ROUTE', 'N25_LIST_ITEM');
  localStorage.setItem(
    PLAN_LIBRARY_KEY,
    JSON.stringify([
      {
        id: 'unlabelled-saved',
        name: 'Device',
        createdAt: plan.updatedAt,
        updatedAt: plan.updatedAt,
        archived: false,
        readiness: 10,
        plan,
      },
    ]),
  );
  handleMoveAuthIdentity(null);
  const listed = listLocalPlans({ includeArchived: true });
  assert.equal(listed.some((row) => row.id === 'unlabelled-saved' && (row.owner ?? null) === null), true);
});
