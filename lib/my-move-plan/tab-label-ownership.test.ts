/**
 * Who owns a plan saved while the sign-in check is running.
 * N1 to N14 call the real plan code. Names match the ruling's table.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleMoveAuthIdentity } from './account-tab';
import {
  attachQuoteCheckToActivePlan,
  detachActivePlanForNewRoute,
  saveActiveGuestPlan,
  saveInventoryOntoActivePlan,
} from './active-plan';
import { seedCalculatorFromPlan } from './calculator-bridge';
import {
  ACTIVE_PLAN_ID_KEY,
  PLAN_LIBRARY_KEY,
  getActivePlanId,
  listLocalPlans,
  mergeCloudPlansIntoLocal,
  openPlanInSession,
  renameLocalPlan,
  snapshotSessionPlanToLibrary,
  upsertActivePlanFromState,
} from './plan-library';
import {
  IDENTITY_CHECKED_KEY,
  markIdentityCheckPending,
} from './plan-owner';
import { localPlansToInsert } from './plan-sync';
import { loadMyMovePlan, saveMyMovePlan } from './storage';
import { EMPTY_PLAN_STATE, MY_MOVE_PLAN_STORAGE_KEY, type MyMovePlanState } from './types';
import { ACTIVE_PARTITION_KEY, storageKeyFor } from '@/lib/save-my-move/device-partition';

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

function planWith(finding: string): MyMovePlanState {
  return {
    ...EMPTY_PLAN_STATE,
    fromPlace: { label: 'Newark, NJ', city: 'Newark', stateCode: 'NJ' },
    toPlace: { label: 'Miami, FL', city: 'Miami', stateCode: 'FL' },
    drivingMiles: 1200,
    quoteChecks: [quoteCheck(finding)],
    updatedAt: '2026-12-23T12:00:00.000Z',
  } as MyMovePlanState;
}

function installBrowser() {
  const local = new Map<string, string>();
  const tabs = new Map<string, Map<string, string>>();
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
  const browser = {
    use(name: string) {
      if (!tabs.has(name)) tabs.set(name, new Map());
      Object.defineProperty(globalThis, 'localStorage', { value: make(local), configurable: true });
      Object.defineProperty(globalThis, 'sessionStorage', { value: make(tabs.get(name)!), configurable: true });
      Object.defineProperty(globalThis, 'window', {
        value: {
          addEventListener() {},
          removeEventListener() {},
          dispatchEvent() {
            return true;
          },
        },
        configurable: true,
      });
    },
  };
  browser.use('t1');
  return browser;
}

function hasMarker(value: unknown, marker: string): boolean {
  return JSON.stringify(value ?? '').includes(marker);
}

function rawRows(): Array<{ id?: string; owner?: string | null; cloudId?: string | null }> {
  const keys = [
    PLAN_LIBRARY_KEY,
    storageKeyFor(PLAN_LIBRARY_KEY, ACCOUNT_A),
    storageKeyFor(PLAN_LIBRARY_KEY, ACCOUNT_B),
  ];
  const rows: Array<{ id?: string; owner?: string | null; cloudId?: string | null }> = [];
  for (const key of keys) {
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) rows.push(...parsed);
  }
  return rows;
}

function rowsWith(marker: string) {
  return rawRows().filter((row) => hasMarker(row, marker));
}

function queuedFor(accountId: string | null, marker: string) {
  return localPlansToInsert(listLocalPlans({ includeArchived: true }), [], accountId).filter((row) =>
    hasMarker(row, marker),
  );
}

function guestHas(marker: string): boolean {
  return (localStorage.getItem(PLAN_LIBRARY_KEY) || '').includes(marker);
}

function accountHas(accountId: string, marker: string): boolean {
  return (localStorage.getItem(storageKeyFor(PLAN_LIBRARY_KEY, accountId)) || '').includes(marker);
}

/** The wizard autosave, Save button, and Open full calculator all do this. */
function wizardSave(state: MyMovePlanState) {
  const snap: MyMovePlanState = { ...state };
  delete snap.planOwner;
  const record = upsertActivePlanFromState(snap);
  if (record) saveMyMovePlan(snap, { owner: record.owner ?? null });
  return record;
}

function seedChecked() {
  sessionStorage.setItem(IDENTITY_CHECKED_KEY, '1');
}

function seedLabelledA(marker: string) {
  seedChecked();
  sessionStorage.setItem(ACTIVE_PARTITION_KEY, ACCOUNT_A);
  const plan = { ...planWith(marker), planOwner: ACCOUNT_A };
  sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(plan));
  localStorage.setItem(
    storageKeyFor(PLAN_LIBRARY_KEY, ACCOUNT_A),
    JSON.stringify([
      {
        id: 'account-existing',
        cloudId: 'cloud-existing',
        owner: ACCOUNT_A,
        name: 'A',
        createdAt: plan.updatedAt,
        updatedAt: '2026-12-22T00:00:00.000Z',
        archived: false,
        readiness: 20,
        plan: planWith(marker),
      },
    ]),
  );
  localStorage.removeItem(ACTIVE_PLAN_ID_KEY);
}

function assertStaysWithA(marker: string, next: string | null) {
  assert.equal(guestHas(marker), false, 'guest copy');
  assert.equal(accountHas(ACCOUNT_B, marker), false, 'B copy');
  assert.equal(queuedFor(ACCOUNT_B, marker).length, 0, 'upload to B');
  assert.equal(queuedFor(null, marker).length, 0, 'guest upload');
  assert.equal(accountHas(ACCOUNT_A, marker), true, 'A copy');
  const owned = rowsWith(marker).filter((row) => row.owner === ACCOUNT_A);
  assert.ok(owned.length >= 1, 'owner A');
  if (next === ACCOUNT_A) {
    const tab = loadMyMovePlan();
    assert.equal(hasMarker(tab, marker), true, 'tab keeps the edit');
    assert.equal(tab?.planOwner, ACCOUNT_A);
  } else {
    assert.equal((sessionStorage.getItem(MY_MOVE_PLAN_STORAGE_KEY) || '').includes(marker), false, 'tab cleared');
  }
}

function labelledDuringCheck(marker: string, next: string | null, saves = 1) {
  installBrowser();
  seedLabelledA(marker);
  markIdentityCheckPending();
  for (let i = 0; i < saves; i += 1) {
    const current = loadMyMovePlan() ?? planWith(marker);
    wizardSave(i === 0 ? current : { ...current, step: 'shortlist' });
  }
  handleMoveAuthIdentity(next);
}

test('N1: labelled A, save during the check, ends signed out', () => {
  labelledDuringCheck('N1_A_SECRET', null);
  assertStaysWithA('N1_A_SECRET', null);
});

test('N2: labelled A, save during the check, ends as B', () => {
  labelledDuringCheck('N2_A_SECRET', ACCOUNT_B);
  assertStaysWithA('N2_A_SECRET', ACCOUNT_B);
  assert.equal(hasMarker(listLocalPlans({ includeArchived: true }), 'N2_A_SECRET'), false);
});

test('N3: labelled A, save during the check, ends as A', () => {
  labelledDuringCheck('N3_A_SECRET', ACCOUNT_A);
  assertStaysWithA('N3_A_SECRET', ACCOUNT_A);
});

test('N4: labelled A, two saves during the check, ends signed out', () => {
  labelledDuringCheck('N4_A_SECRET', null, 2);
  assertStaysWithA('N4_A_SECRET', null);
});

test('N5: late save after the account changed is refused', () => {
  installBrowser();
  seedChecked();
  handleMoveAuthIdentity(ACCOUNT_A);
  saveActiveGuestPlan(planWith('N5_LAST'));
  const savedId = getActivePlanId();
  assert.ok(savedId);
  handleMoveAuthIdentity(ACCOUNT_B);
  sessionStorage.setItem(
    MY_MOVE_PLAN_STORAGE_KEY,
    JSON.stringify({ ...planWith('N5_LATE'), planOwner: ACCOUNT_A }),
  );
  const record = wizardSave(planWith('N5_LATE'));
  assert.equal(record, null);
  assert.equal(sessionStorage.getItem(MY_MOVE_PLAN_STORAGE_KEY), null);
  assert.equal(guestHas('N5_LATE'), false);
  assert.equal(accountHas(ACCOUNT_B, 'N5_LATE'), false);
  assert.equal(accountHas(ACCOUNT_A, 'N5_LATE'), false);
  assert.equal(queuedFor(ACCOUNT_B, 'N5_LATE').length, 0);
  let seeded = 0;
  assert.equal(
    seedCalculatorFromPlan({
      loadFromShare() {
        seeded += 1;
      },
    }),
    false,
  );
  assert.equal(seeded, 0);
  assert.equal(accountHas(ACCOUNT_A, 'N5_LAST'), true);
  handleMoveAuthIdentity(ACCOUNT_A);
  openPlanInSession(savedId!);
  const back = loadMyMovePlan();
  assert.equal(hasMarker(back, 'N5_LAST'), true);
  assert.equal(hasMarker(back, 'N5_LATE'), false);
  assert.equal(hasMarker(listLocalPlans({ includeArchived: true }), 'N5_LATE'), false);
});

function seedUnlabelledTab(marker: string) {
  installBrowser();
  seedChecked();
  sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(planWith(marker)));
  localStorage.removeItem(ACTIVE_PLAN_ID_KEY);
  localStorage.removeItem(PLAN_LIBRARY_KEY);
}

function assertUnknownStays(marker: string, next: string | null) {
  const listed = listLocalPlans({ includeArchived: true });
  assert.equal(hasMarker(listed, marker), true, 'stays visible');
  const owned = rowsWith(marker);
  assert.ok(owned.length >= 1);
  for (const row of owned) {
    assert.equal(row.owner ?? null, null, 'no account or guest label');
  }
  assert.equal(queuedFor(next, marker).length, 0, 'not queued');
  assert.equal(accountHas(ACCOUNT_A, marker), false);
  assert.equal(accountHas(ACCOUNT_B, marker), false);
}

test('N6 during: unlabelled tab, automatic save during the check, ends as B', () => {
  const marker = 'N6_DURING_SECRET';
  seedUnlabelledTab(marker);
  markIdentityCheckPending();
  wizardSave(planWith(marker));
  handleMoveAuthIdentity(ACCOUNT_B);
  snapshotSessionPlanToLibrary();
  assertUnknownStays(marker, ACCOUNT_B);
});

test('N6 after: unlabelled tab, automatic save after the check, ends as B', () => {
  const marker = 'N6_AFTER_SECRET';
  seedUnlabelledTab(marker);
  markIdentityCheckPending();
  handleMoveAuthIdentity(ACCOUNT_B);
  wizardSave(planWith(marker));
  snapshotSessionPlanToLibrary();
  assertUnknownStays(marker, ACCOUNT_B);
});

test('N6 never: unlabelled tab, no save before the plans page, ends as B', () => {
  const marker = 'N6_NEVER_SECRET';
  seedUnlabelledTab(marker);
  markIdentityCheckPending();
  handleMoveAuthIdentity(ACCOUNT_B);
  snapshotSessionPlanToLibrary();
  assertUnknownStays(marker, ACCOUNT_B);
});

test('N7: existing unlabelled plan, opened during the check, ends as B', () => {
  const marker = 'N7_OPEN_SECRET';
  installBrowser();
  seedChecked();
  const plan = planWith(marker);
  localStorage.setItem(
    PLAN_LIBRARY_KEY,
    JSON.stringify([
      {
        id: 'legacy-open',
        name: 'Legacy',
        createdAt: plan.updatedAt,
        updatedAt: '2026-12-22T00:00:00.000Z',
        archived: false,
        readiness: 1,
        plan,
      },
    ]),
  );
  localStorage.setItem(ACTIVE_PLAN_ID_KEY, 'legacy-open');
  sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(plan));
  markIdentityCheckPending();
  wizardSave(plan);
  handleMoveAuthIdentity(ACCOUNT_B);
  snapshotSessionPlanToLibrary();
  assert.equal(queuedFor(ACCOUNT_B, marker).length, 0);
  assert.equal(hasMarker(listLocalPlans({ includeArchived: true }), marker), true);
  const row = rowsWith(marker).find((item) => item.id === 'legacy-open');
  assert.ok(row);
  assert.equal(row?.owner ?? null, null);
  assert.equal(accountHas(ACCOUNT_B, marker), false);
});

function releaseDay(when: 'during' | 'after' | 'never') {
  const marker = `N8_${when}_SECRET`;
  const browser = installBrowser();
  const plan = planWith(marker);
  const row = {
    id: 'rowA',
    cloudId: 'cA',
    name: 'A',
    createdAt: plan.updatedAt,
    updatedAt: '2026-12-22T00:00:00.000Z',
    archived: false,
    readiness: 20,
    plan,
  };
  localStorage.setItem(PLAN_LIBRARY_KEY, JSON.stringify([row]));
  localStorage.setItem(ACTIVE_PLAN_ID_KEY, 'rowA');
  sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(plan));
  browser.use('t2');
  sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(plan));
  browser.use('t1');
  markIdentityCheckPending();
  handleMoveAuthIdentity(ACCOUNT_A);
  mergeCloudPlansIntoLocal(
    [
      {
        id: 'cA',
        name: 'A',
        plan,
        archived: false,
        created_at: plan.updatedAt,
        updated_at: row.updatedAt,
      },
    ],
    { listedForAccountId: ACCOUNT_A },
  );
  wizardSave(plan);
  handleMoveAuthIdentity(null);
  const activeAfterSignOut = localStorage.getItem(ACTIVE_PLAN_ID_KEY);
  browser.use('t2');
  markIdentityCheckPending();
  if (when === 'during') wizardSave(plan);
  handleMoveAuthIdentity(ACCOUNT_B);
  if (when === 'after') wizardSave(plan);
  snapshotSessionPlanToLibrary();
  const listed = listLocalPlans({ includeArchived: true });
  return {
    marker,
    activeAfterSignOut,
    visible: listed.filter((item) => hasMarker(item, marker)).length,
    upload: localPlansToInsert(listed, [], ACCOUNT_B).filter((item) => hasMarker(item, marker)).length,
  };
}

test('N8 during: release-day two tabs, save during the check, ends as B', () => {
  const result = releaseDay('during');
  assert.equal(result.activeAfterSignOut, null);
  assert.equal(result.visible > 0, true);
  assert.equal(result.upload, 0);
});

test('N8 after: release-day two tabs, save after the check, ends as B', () => {
  const result = releaseDay('after');
  assert.equal(result.upload, 0);
  assert.equal(result.visible > 0, true);
});

test('N8 never: release-day two tabs, plans page only, ends as B', () => {
  const result = releaseDay('never');
  assert.equal(result.upload, 0);
  assert.equal(result.visible > 0, true);
});

test('N9: unlabelled saves ending signed out stay visible and unlabelled', () => {
  const during = 'N9_DURING_SECRET';
  seedUnlabelledTab(during);
  markIdentityCheckPending();
  wizardSave(planWith(during));
  handleMoveAuthIdentity(null);
  snapshotSessionPlanToLibrary();
  assertUnknownStays(during, null);

  const opened = 'N9_OPEN_SECRET';
  installBrowser();
  seedChecked();
  const plan = planWith(opened);
  localStorage.setItem(
    PLAN_LIBRARY_KEY,
    JSON.stringify([
      {
        id: 'legacy-signed-out',
        name: 'Legacy',
        createdAt: plan.updatedAt,
        updatedAt: '2026-12-22T00:00:00.000Z',
        archived: false,
        readiness: 1,
        plan,
      },
    ]),
  );
  localStorage.setItem(ACTIVE_PLAN_ID_KEY, 'legacy-signed-out');
  sessionStorage.setItem(MY_MOVE_PLAN_STORAGE_KEY, JSON.stringify(plan));
  markIdentityCheckPending();
  wizardSave(plan);
  handleMoveAuthIdentity(null);
  snapshotSessionPlanToLibrary();
  assertUnknownStays(opened, null);
});

test('N10: a signed-in edit, rename, or explicit Save claims an unlabelled plan', () => {
  installBrowser();
  seedChecked();
  const plan = planWith('N10_CLAIM_SECRET');
  localStorage.setItem(
    PLAN_LIBRARY_KEY,
    JSON.stringify([
      {
        id: 'claim-me',
        name: 'Legacy',
        createdAt: plan.updatedAt,
        updatedAt: '2026-12-22T00:00:00.000Z',
        archived: false,
        readiness: 1,
        plan,
      },
    ]),
  );
  localStorage.setItem(ACTIVE_PLAN_ID_KEY, 'claim-me');
  handleMoveAuthIdentity(ACCOUNT_A);
  const edited = upsertActivePlanFromState({
    ...plan,
    quoteChecks: [quoteCheck('N10_CLAIM_SECRET'), quoteCheck('N10_EDIT_SECRET')],
  });
  assert.equal(edited?.owner, ACCOUNT_A);
  assert.equal(edited?.id, 'claim-me');

  installBrowser();
  seedChecked();
  localStorage.setItem(
    PLAN_LIBRARY_KEY,
    JSON.stringify([
      {
        id: 'rename-me',
        name: 'Legacy',
        createdAt: plan.updatedAt,
        updatedAt: '2026-12-22T00:00:00.000Z',
        archived: false,
        readiness: 1,
        plan: planWith('N10_RENAME_SECRET'),
      },
    ]),
  );
  localStorage.setItem(ACTIVE_PLAN_ID_KEY, 'rename-me');
  handleMoveAuthIdentity(ACCOUNT_A);
  renameLocalPlan('rename-me', 'Named by A');
  assert.equal(
    listLocalPlans({ includeArchived: true }).find((row) => row.id === 'rename-me')?.owner,
    ACCOUNT_A,
  );

  installBrowser();
  seedChecked();
  localStorage.setItem(
    PLAN_LIBRARY_KEY,
    JSON.stringify([
      {
        id: 'save-me',
        name: 'Legacy',
        createdAt: plan.updatedAt,
        updatedAt: '2026-12-22T00:00:00.000Z',
        archived: false,
        readiness: 1,
        plan: planWith('N10_SAVE_SECRET'),
      },
    ]),
  );
  localStorage.setItem(ACTIVE_PLAN_ID_KEY, 'save-me');
  handleMoveAuthIdentity(ACCOUNT_A);
  openPlanInSession('save-me');
  const saved = snapshotSessionPlanToLibrary({ claim: true });
  assert.equal(saved?.owner, ACCOUNT_A);
  assert.equal(saved?.id, 'save-me');
  assert.equal(queuedFor(ACCOUNT_A, 'N10_SAVE_SECRET').length, 1);
});

test('N11: a new plan started during the check is labelled when the check ends', () => {
  for (const next of [ACCOUNT_A, ACCOUNT_B, null] as const) {
    installBrowser();
    markIdentityCheckPending();
    const marker = next === ACCOUNT_A ? 'N11_A' : next === ACCOUNT_B ? 'N11_B' : 'N11_OUT';
    saveActiveGuestPlan(planWith(marker));
    const id = getActivePlanId();
    assert.ok(id);
    assert.equal(listLocalPlans({ includeArchived: true }).find((row) => row.id === id)?.owner, undefined);
    handleMoveAuthIdentity(next);
    assert.equal(
      listLocalPlans({ includeArchived: true }).find((row) => row.id === id)?.owner,
      next ?? 'guest',
    );
  }
});

test('N12: a guest copy during the check matches the previous result', () => {
  for (const next of [null, ACCOUNT_B] as const) {
    installBrowser();
    seedChecked();
    const marker = next === ACCOUNT_B ? 'N12_GUEST_B' : 'N12_GUEST_OUT';
    sessionStorage.setItem(
      MY_MOVE_PLAN_STORAGE_KEY,
      JSON.stringify({ ...planWith(marker), planOwner: 'guest' }),
    );
    localStorage.removeItem(ACTIVE_PLAN_ID_KEY);
    markIdentityCheckPending();
    wizardSave(planWith(marker));
    handleMoveAuthIdentity(next);
    const owned = rowsWith(marker);
    assert.equal(owned.length, 1);
    assert.equal(owned[0]?.owner, next ?? 'guest');
  }
});

test('N13: Start a new plan does not inherit the old copy label', () => {
  installBrowser();
  seedChecked();
  handleMoveAuthIdentity(ACCOUNT_A);
  saveActiveGuestPlan(planWith('N13_OLD'));
  const oldId = getActivePlanId();
  assert.ok(oldId);
  detachActivePlanForNewRoute();
  markIdentityCheckPending();
  saveActiveGuestPlan(planWith('N13_NEW'));
  const newId = getActivePlanId();
  assert.ok(newId);
  assert.notEqual(newId, oldId);
  handleMoveAuthIdentity(ACCOUNT_B);
  assert.equal(rowsWith('N13_OLD').find((row) => row.id === oldId)?.owner, ACCOUNT_A);
  assert.equal(rowsWith('N13_NEW').find((row) => row.id === newId)?.owner, ACCOUNT_B);
});

function runChannel(marker: string, next: string | null, save: () => void) {
  installBrowser();
  seedLabelledA(marker);
  markIdentityCheckPending();
  save();
  handleMoveAuthIdentity(next);
  assertStaysWithA(marker, next);
}

test('N14 autosave: labelled A during the check, ends signed out', () => {
  runChannel('N14_AUTO_OUT', null, () => {
    wizardSave(planWith('N14_AUTO_OUT'));
  });
});

test('N14 autosave: labelled A during the check, ends as B', () => {
  runChannel('N14_AUTO_B', ACCOUNT_B, () => {
    wizardSave(planWith('N14_AUTO_B'));
  });
});

test('N14 save button: labelled A during the check, ends signed out and as B', () => {
  runChannel('N14_BUTTON_OUT', null, () => {
    wizardSave(planWith('N14_BUTTON_OUT'));
  });
  runChannel('N14_BUTTON_B', ACCOUNT_B, () => {
    wizardSave(planWith('N14_BUTTON_B'));
  });
});

test('N14 open full calculator: labelled A during the check, ends signed out and as B', () => {
  const openCalculator = (marker: string) => {
    const snap: MyMovePlanState = { ...planWith(marker), inventory: [{ id: 'box', name: 'Box', volume: 8, quantity: 1 }] };
    delete snap.planOwner;
    const record = upsertActivePlanFromState(snap);
    if (!record) return record;
    const saved = saveMyMovePlan(snap, { owner: record.owner ?? null });
    if (!saved) return null;
    seedCalculatorFromPlan({ loadFromShare() {} });
    return record;
  };
  runChannel('N14_CALC_OUT', null, () => {
    openCalculator('N14_CALC_OUT');
  });
  runChannel('N14_CALC_B', ACCOUNT_B, () => {
    openCalculator('N14_CALC_B');
  });
});

test('N14 calculator inventory: labelled A during the check, ends signed out and as B', () => {
  const saveInventory = () => {
    saveInventoryOntoActivePlan([{ id: 'box', name: 'Box', volume: 8, quantity: 1 }]);
  };
  runChannel('N14_INV_OUT', null, saveInventory);
  runChannel('N14_INV_B', ACCOUNT_B, saveInventory);
});

test('N14 quote check: labelled A during the check, ends signed out and as B', () => {
  const saveQuote = (marker: string) => {
    attachQuoteCheckToActivePlan({
      id: `extra-${marker}`,
      savedAt: '2026-12-23T01:00:00.000Z',
      estimateTypeLabel: 'Binding',
      summaryHeadline: 'Another look',
      findingTitles: [`${marker}_EXTRA`],
      toolPath: '/tools/move-quote-check',
    });
  };
  runChannel('N14_QUOTE_OUT', null, () => saveQuote('N14_QUOTE_OUT'));
  runChannel('N14_QUOTE_B', ACCOUNT_B, () => saveQuote('N14_QUOTE_B'));
});

test('N14 plans page: labelled A during the check, ends signed out and as B', () => {
  runChannel('N14_PAGE_OUT', null, () => {
    snapshotSessionPlanToLibrary();
  });
  runChannel('N14_PAGE_B', ACCOUNT_B, () => {
    snapshotSessionPlanToLibrary();
  });
});
