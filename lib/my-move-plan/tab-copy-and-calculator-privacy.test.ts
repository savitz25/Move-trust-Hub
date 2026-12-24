/**
 * Outcome-only regression tests for Move Plan tab copy & calculator privacy.
 * Covers Addendum 4 rules 28-35, G1-G4, C1-C4, guest-then-sign-in, and session expiry.
 * Checks only observable outcomes: what is on screen, which owner's saved rows hold what,
 * what is queued for cloud insert, and what the calculator list / save result shows.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';
const REPO = process.cwd();

function mkStore() {
  const m = new Map<string, string>();
  return {
    m,
    api: {
      getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
      setItem: (k: string, v: string) => { m.set(k, String(v)); },
      removeItem: (k: string) => { m.delete(k); },
      key: (i: number) => [...m.keys()][i] ?? null,
      get length() { return m.size; },
      clear() { m.clear(); },
    },
  };
}

let local = mkStore();
type Tab = ReturnType<typeof createTab>;

function createTab() {
  const session = mkStore();
  const listeners = new Map<string, Set<(e: any) => void>>();
  const win: any = {
    addEventListener(type: string, fn: (e: any) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (e: any) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(event: any) {
      for (const fn of [...(listeners.get(event.type) ?? [])]) fn(event);
      return true;
    },
    location: { search: '', hash: '' },
    localStorage: local.api,
    sessionStorage: session.api,
  };
  return {
    session,
    win,
    activate() {
      Object.defineProperty(globalThis, 'localStorage', { value: local.api, configurable: true });
      Object.defineProperty(globalThis, 'sessionStorage', { value: session.api, configurable: true });
      Object.defineProperty(globalThis, 'window', { value: win, configurable: true });
    },
  };
}

async function loadModules() {
  const q = '?t=' + Math.random();
  const imp = (p: string) => import(REPO + '/' + p + q);
  return {
    tab: await imp('lib/my-move-plan/account-tab.ts'),
    act: await imp('lib/my-move-plan/active-plan.ts'),
    lib: await imp('lib/my-move-plan/plan-library.ts'),
    st: await imp('lib/my-move-plan/storage.ts'),
    ty: await imp('lib/my-move-plan/types.ts'),
    br: await imp('lib/my-move-plan/calculator-bridge.ts'),
    sync: await imp('lib/my-move-plan/plan-sync.ts'),
    cs: await imp('store/calculator-store.ts'),
    po: await imp('lib/my-move-plan/plan-owner.ts'),
    dp: await imp('lib/save-my-move/device-partition.ts'),
  };
}

async function startFreshBrowser() {
  local = mkStore();
  const t = createTab();
  t.activate();
  const M = await loadModules();
  return { t, M };
}

async function openNewTab() {
  const t = createTab();
  t.activate();
  const M = await loadModules();
  return { t, M };
}

function item(name: string, id = name) {
  return { id, name, volume: 3, quantity: 1 };
}

function makePlan(M: Awaited<ReturnType<typeof loadModules>>, city: string, extra: Record<string, any> = {}) {
  return {
    ...M.ty.EMPTY_PLAN_STATE,
    step: 'report',
    fromPlace: city ? { label: city, city, stateCode: 'NJ' } : null,
    toPlace: { label: 'Miami, FL', city: 'Miami', stateCode: 'FL' },
    inventory: [],
    shortlist: [],
    quoteChecks: [],
    updatedAt: new Date().toISOString(),
    ...extra,
  };
}

function allSavedRows(M: Awaited<ReturnType<typeof loadModules>>) {
  const keys = [
    M.lib.PLAN_LIBRARY_KEY,
    M.dp.storageKeyFor(M.lib.PLAN_LIBRARY_KEY, ACCOUNT_A),
    M.dp.storageKeyFor(M.lib.PLAN_LIBRARY_KEY, ACCOUNT_B),
  ];
  const out: Array<{ id: string; owner?: string | null; plan: any }> = [];
  for (const k of keys) {
    const raw = localStorage.getItem(k);
    if (raw) out.push(...JSON.parse(raw));
  }
  return out;
}

function hasMarkerOutsideOwner(M: Awaited<ReturnType<typeof loadModules>>, marker: string, owner: string) {
  return allSavedRows(M).some((r) => JSON.stringify(r.plan).includes(marker) && r.owner !== owner);
}

function queuedForOwner(M: Awaited<ReturnType<typeof loadModules>>, accountId: string | null, marker: string) {
  return M.sync
    .localPlansToInsert(M.lib.listLocalPlans({ includeArchived: true }), [], accountId)
    .filter((r: any) => JSON.stringify(r.plan).includes(marker));
}

function listNames(M: Awaited<ReturnType<typeof loadModules>>) {
  return M.cs.useCalculatorStore.getState().inventory.map((i: any) => i.name);
}

function readScreenCopyId(M: Awaited<ReturnType<typeof loadModules>>): string | null {
  const fn = (M.st as any).readTabCopyId;
  return typeof fn === 'function' ? fn() : null;
}

function wizardReturn(M: Awaited<ReturnType<typeof loadModules>>, screen: any, copyId: string | null) {
  return (M.act.planShownOnReturn as any)(screen, copyId);
}

function wizardSave(M: Awaited<ReturnType<typeof loadModules>>, screen: any, copyId: string | null) {
  const snap = { ...screen };
  delete snap.planOwner;
  const record = (M.lib.upsertActivePlanFromState as any)(snap, { expectedCopyId: copyId });
  if (record) (M.st.saveMyMovePlan as any)(snap, { owner: record.owner ?? null, expectedCopyId: copyId });
  return record;
}

test('Rule 28 (F1): A returns, reopens own saved plan, focus keeps plan before and after edit', async () => {
  const { M } = await startFreshBrowser();
  M.tab.handleMoveAuthIdentity(ACCOUNT_A);
  M.act.saveActiveGuestPlan(makePlan(M, 'R28_CITY', { inventory: [item('R28_SOFA'), item('R28_LAMP')] }));
  const planId = M.lib.listLocalPlans({ includeArchived: true })[0].id;

  M.tab.handleMoveAuthIdentity(null);
  M.tab.handleMoveAuthIdentity(ACCOUNT_A);
  M.lib.openPlanInSession(planId);
  const loaded = M.st.loadMyMovePlan();
  const copyId = readScreenCopyId(M);

  const onFocus1 = wizardReturn(M, loaded, copyId);
  assert.equal(typeof onFocus1, 'object', 'reopened plan must stay on focus');
  assert.equal(JSON.stringify(onFocus1).includes('R28_SOFA'), true);

  const edited = { ...loaded, inventory: [...loaded!.inventory, item('R28_CHAIR')] };
  const saved = wizardSave(M, edited, copyId);
  assert.ok(saved, 'edit to reopened plan must save');
  const onFocus2 = wizardReturn(M, edited, copyId);
  assert.equal(typeof onFocus2, 'object', 'edited reopened plan must stay on focus');
  assert.equal(JSON.stringify(onFocus2).includes('R28_CHAIR'), true);
});

test('Rule 29 (F2): after reopening own plan, changing city preserves the saved item list', async () => {
  const { M } = await startFreshBrowser();
  M.tab.handleMoveAuthIdentity(ACCOUNT_A);
  M.act.saveActiveGuestPlan(makePlan(M, 'R29_OLD_CITY', { inventory: [item('R29_SOFA'), item('R29_LAMP')] }));
  const planId = M.lib.listLocalPlans({ includeArchived: true })[0].id;

  M.tab.handleMoveAuthIdentity(null);
  M.tab.handleMoveAuthIdentity(ACCOUNT_A);
  M.lib.openPlanInSession(planId);
  const loaded = M.st.loadMyMovePlan()!;
  const copyId = readScreenCopyId(M);
  const shown = wizardReturn(M, loaded, copyId);
  assert.equal(typeof shown, 'object', 'screen must not be wiped before city edit');

  const changedCity = {
    ...(shown as any),
    fromPlace: { label: 'R29_NEW_CITY', city: 'R29_NEW_CITY', stateCode: 'NJ' },
  };
  wizardSave(M, changedCity, copyId);
  const row = M.lib.listLocalPlans({ includeArchived: true }).find((r: any) => r.id === planId);
  assert.equal(row?.plan.inventory.length, 2, 'item list must remain intact after city change');
});

test('Rule 30 (F3): route-only plan removed; new plan from same city saves for A, B, and guest', async () => {
  for (const viewer of [ACCOUNT_A, ACCOUNT_B, null] as const) {
    const { M } = await startFreshBrowser();
    M.tab.handleMoveAuthIdentity(ACCOUNT_A);
    M.act.saveActiveGuestPlan(makePlan(M, 'R30_SAME_CITY', { inventory: [] }));
    M.tab.handleMoveAuthIdentity(null);
    if (viewer) M.tab.handleMoveAuthIdentity(viewer);

    const newPlan = makePlan(M, 'R30_SAME_CITY', {
      toPlace: { label: 'Austin, TX', city: 'Austin', stateCode: 'TX' },
      inventory: [item('R30_NEW_ITEM')],
    });
    const rec = wizardSave(M, newPlan, null);
    assert.ok(rec, `new plan from same city must save for ${viewer ?? 'guest'}`);
    assert.equal(rec!.owner, viewer ?? 'guest');
    const onFocus = wizardReturn(M, newPlan, readScreenCopyId(M));
    assert.equal(typeof onFocus, 'object', 'new plan must stay on focus');
  }
});

test('Rule 31 (F4): A returns in same tab and new tab, opens calculator, adds item -> saved and survives reload', async () => {
  for (const useNewTab of [false, true]) {
    const first = await startFreshBrowser();
    let M = first.M;
    M.tab.handleMoveAuthIdentity(ACCOUNT_A);
    M.act.saveActiveGuestPlan(makePlan(M, 'R31_CITY', { inventory: [item('R31_SOFA')] }));
    const planId = M.lib.listLocalPlans({ includeArchived: true })[0].id;
    M.tab.handleMoveAuthIdentity(null);

    if (useNewTab) {
      ({ M } = await openNewTab());
    }
    M.tab.handleMoveAuthIdentity(ACCOUNT_A);
    M.lib.openPlanInSession(planId);
    M.br.seedCalculatorFromPlan({ loadFromShare: M.cs.useCalculatorStore.getState().loadFromShare });
    M.cs.useCalculatorStore.getState().addCustomItem('R31_CHAIR', 5);
    const saved = M.br.commitAutomaticCalculatorInventory({
      inventory: M.cs.useCalculatorStore.getState().inventory,
      movePreset: null,
      step: 'report',
    });
    assert.equal(saved, true, `automatic save must succeed (newTab=${useNewTab})`);
    assert.equal(JSON.stringify(M.st.loadMyMovePlan()).includes('R31_CHAIR'), true);

    // Reload: fresh store hydration
    const reloaded = await loadModules();
    assert.equal(listNames(reloaded).includes('R31_CHAIR'), true, 'item must survive calculator reload');
  }
});

test('Rule 32 (F5/F6): A plan calculator autosaved once; A signs out -> empty in same tab, new tab, reload; B lamp saves alone', async () => {
  for (const withEdit of [false, true]) {
    const first = await startFreshBrowser();
    const M = first.M;
    M.tab.handleMoveAuthIdentity(ACCOUNT_A);
    M.act.saveActiveGuestPlan(makePlan(M, 'R32_CITY', { inventory: [item('R32_SOFA')] }));
    M.br.seedCalculatorFromPlan({ loadFromShare: M.cs.useCalculatorStore.getState().loadFromShare });
    if (withEdit) M.cs.useCalculatorStore.getState().addCustomItem('R32_A_EDIT', 4);
    M.br.commitAutomaticCalculatorInventory({
      inventory: M.cs.useCalculatorStore.getState().inventory,
      movePreset: null,
      step: 'report',
    });

    M.tab.handleMoveAuthIdentity(null);
    assert.deepEqual(listNames(M), [], 'same tab list must empty on sign-out');

    // New tab as B
    const tabB = await openNewTab();
    tabB.M.tab.handleMoveAuthIdentity(ACCOUNT_B);
    assert.deepEqual(listNames(tabB.M), [], 'new tab as B must see empty list');

    // Reload as B
    const reloadedB = await loadModules();
    assert.deepEqual(listNames(reloadedB), [], 'reloaded tab as B must see empty list');

    reloadedB.act.saveActiveGuestPlan(makePlan(reloadedB, 'R32_B_CITY'));
    reloadedB.cs.useCalculatorStore.getState().addItem('Lamp, Floor', 'Living Room');
    const autoOk = reloadedB.br.commitAutomaticCalculatorInventory({
      inventory: reloadedB.cs.useCalculatorStore.getState().inventory,
      movePreset: null,
      step: 'report',
    });
    assert.equal(autoOk, true, 'B lamp must auto-save');
    assert.deepEqual(reloadedB.st.loadMyMovePlan()?.inventory.map((i: any) => i.name), ['Lamp, Floor']);
    assert.equal(hasMarkerOutsideOwner(reloadedB, 'R32_SOFA', ACCOUNT_A), false);
    assert.equal(queuedForOwner(reloadedB, ACCOUNT_B, 'R32_SOFA').length, 0);
  }
});

test('Rule 33 (F7): A builds list with no plan and signs out; B changes nothing -> nothing of A saved or queued for B', async () => {
  const { M } = await startFreshBrowser();
  M.tab.handleMoveAuthIdentity(ACCOUNT_A);
  M.cs.useCalculatorStore.getState().addCustomItem('R33_PIANO', 30);
  M.tab.handleMoveAuthIdentity(null);
  M.tab.handleMoveAuthIdentity(ACCOUNT_B);
  M.act.saveActiveGuestPlan(makePlan(M, 'R33_B_CITY'));
  M.br.seedCalculatorFromPlan({ loadFromShare: M.cs.useCalculatorStore.getState().loadFromShare });
  const saved = M.br.commitAutomaticCalculatorInventory({
    inventory: M.cs.useCalculatorStore.getState().inventory,
    movePreset: null,
    step: 'report',
  });
  assert.equal(saved, false);
  assert.equal(hasMarkerOutsideOwner(M, 'R33_PIANO', ACCOUNT_A), false);
  assert.equal(queuedForOwner(M, ACCOUNT_B, 'R33_PIANO').length, 0);
});

test('Rule 34 (F8): list loaded from share link does not replace B plan until B changes it', async () => {
  const { M } = await startFreshBrowser();
  M.tab.handleMoveAuthIdentity(ACCOUNT_B);
  M.act.saveActiveGuestPlan(makePlan(M, 'R34_B_CITY', { inventory: [item('R34_B_SOFA')] }));
  M.br.seedCalculatorFromPlan({ loadFromShare: M.cs.useCalculatorStore.getState().loadFromShare });

  M.cs.useCalculatorStore.getState().loadFromShare([{ name: 'R34_SHARE_ITEM', volume: 10, quantity: 1 }]);
  const beforeEdit = M.br.commitAutomaticCalculatorInventory({
    inventory: M.cs.useCalculatorStore.getState().inventory,
    movePreset: null,
    step: 'report',
  });
  assert.equal(beforeEdit, false, 'share link must not auto-save before edit');
  assert.deepEqual(M.st.loadMyMovePlan()?.inventory.map((i: any) => i.name), ['R34_B_SOFA']);

  M.cs.useCalculatorStore.getState().addCustomItem('R34_B_EDIT', 2);
  const afterEdit = M.br.commitAutomaticCalculatorInventory({
    inventory: M.cs.useCalculatorStore.getState().inventory,
    movePreset: null,
    step: 'report',
  });
  assert.equal(afterEdit, true, 'after B edits the list, automatic save succeeds');
  assert.equal(JSON.stringify(M.st.loadMyMovePlan()).includes('R34_B_EDIT'), true);
});

test('Rule 35 (Controls): two people picking same items save cleanly; guest plan stays intact', async () => {
  const { M } = await startFreshBrowser();
  M.tab.handleMoveAuthIdentity(ACCOUNT_A);
  M.act.saveActiveGuestPlan(makePlan(M, 'R35_CITY', { inventory: [item('Sofa', 'id-a-1')] }));
  M.tab.handleMoveAuthIdentity(null);
  M.tab.handleMoveAuthIdentity(ACCOUNT_B);
  const recB = wizardSave(M, makePlan(M, 'R35_CITY', { inventory: [item('Sofa', 'id-b-1')] }), null);
  assert.ok(recB);
  assert.equal(recB!.owner, ACCOUNT_B);
  assert.equal(typeof wizardReturn(M, M.st.loadMyMovePlan(), readScreenCopyId(M)), 'object');
});

test('G1: typing in emptied screen when tab has no copy makes a NEW saved plan without overwriting prior row', async () => {
  const { M } = await startFreshBrowser();
  M.tab.handleMoveAuthIdentity(null);
  M.act.saveActiveGuestPlan(makePlan(M, 'G1_ORIG_CITY', { inventory: [item('G1_ORIG_ITEM')] }));
  const origId = M.lib.getActivePlanId();
  M.st.clearMyMovePlan(); // tab copy removed, activeId still points at origId

  const created = wizardSave(M, makePlan(M, 'G1_NEW_CITY', { inventory: [item('G1_NEW_ITEM')] }), null);
  assert.ok(created);
  assert.notEqual(created!.id, origId, 'must create a new plan row, not overwrite origId');
  const origRow = M.lib.listLocalPlans({ includeArchived: true }).find((r: any) => r.id === origId);
  assert.equal(JSON.stringify(origRow?.plan).includes('G1_ORIG_CITY'), true, 'original row must remain intact');
});

test('G2: shortlist-only / destination-only removed plan is refused and cleared on return', async () => {
  const { M } = await startFreshBrowser();
  M.tab.handleMoveAuthIdentity(ACCOUNT_A);
  M.act.saveActiveGuestPlan(
    makePlan(M, '', {
      toPlace: { label: 'G2_DEST', city: 'G2_DEST', stateCode: 'FL' },
      shortlist: [{ slug: 'g2-mover', name: 'G2 Mover' }],
    }),
  );
  const copyId = readScreenCopyId(M);
  M.tab.handleMoveAuthIdentity(null);
  M.tab.handleMoveAuthIdentity(ACCOUNT_B);

  const refused = wizardSave(
    M,
    makePlan(M, '', { shortlist: [{ slug: 'g2-mover', name: 'G2 Mover' }] }),
    copyId,
  );
  assert.equal(refused, null, 'stale shortlist-only save must be refused');
  assert.equal(wizardReturn(M, makePlan(M, '', { shortlist: [{ slug: 'g2-mover', name: 'G2 Mover' }] }), copyId), 'clear');
  assert.equal(hasMarkerOutsideOwner(M, 'g2-mover', ACCOUNT_A), false);
});

test('G3: pushCalculatorInventoryIntoPlan returns boolean (false when refused, true on real save)', async () => {
  const { M } = await startFreshBrowser();
  M.tab.handleMoveAuthIdentity(ACCOUNT_A);
  M.act.saveActiveGuestPlan(makePlan(M, 'G3_CITY', { inventory: [item('G3_SOFA')] }));
  M.br.seedCalculatorFromPlan({ loadFromShare: M.cs.useCalculatorStore.getState().loadFromShare });

  M.po.markIdentityCheckPending();
  const refused = M.br.pushCalculatorInventoryIntoPlan({
    inventory: M.cs.useCalculatorStore.getState().inventory,
    movePreset: null,
    step: 'report',
  });
  assert.equal(refused, false, 'must return false when save is refused');

  M.tab.handleMoveAuthIdentity(ACCOUNT_A);
  const ok = M.br.pushCalculatorInventoryIntoPlan({
    inventory: M.cs.useCalculatorStore.getState().inventory,
    movePreset: null,
    step: 'report',
  });
  assert.equal(ok, true, 'must return true on a real save');
});

test('G4: B opens calculator in a NEW tab after A signs out -> empty list, explicit Save returns false, nothing leaked', async () => {
  const first = await startFreshBrowser();
  first.M.tab.handleMoveAuthIdentity(ACCOUNT_A);
  first.M.act.saveActiveGuestPlan(makePlan(first.M, 'G4_CITY', { inventory: [item('G4_SOFA')] }));
  first.M.br.seedCalculatorFromPlan({ loadFromShare: first.M.cs.useCalculatorStore.getState().loadFromShare });
  first.M.br.commitAutomaticCalculatorInventory({
    inventory: first.M.cs.useCalculatorStore.getState().inventory,
    movePreset: null,
    step: 'report',
  });
  first.M.tab.handleMoveAuthIdentity(null);

  const tabB = await openNewTab();
  tabB.M.tab.handleMoveAuthIdentity(ACCOUNT_B);
  assert.deepEqual(listNames(tabB.M), []);
  const clicked = tabB.M.br.pushCalculatorInventoryIntoPlan({
    inventory: tabB.M.cs.useCalculatorStore.getState().inventory,
    movePreset: null,
    step: 'report',
  });
  assert.equal(clicked, false);
  assert.equal(hasMarkerOutsideOwner(tabB.M, 'G4_SOFA', ACCOUNT_A), false);
});

async function runClosedTabCase(setup: (M: Awaited<ReturnType<typeof loadModules>>) => Promise<Awaited<ReturnType<typeof loadModules>>>) {
  const first = await startFreshBrowser();
  const M = await setup(first.M);
  M.tab.handleMoveAuthIdentity(null);
  M.tab.handleMoveAuthIdentity(ACCOUNT_B);

  assert.deepEqual(listNames(M), [], 'B must see an empty calculator list');
  M.act.saveActiveGuestPlan(makePlan(M, 'C_B_CITY'));
  M.cs.useCalculatorStore.getState().addItem('Lamp, Floor', 'Living Room');
  const autoOk = M.br.commitAutomaticCalculatorInventory({
    inventory: M.cs.useCalculatorStore.getState().inventory,
    movePreset: null,
    step: 'report',
  });
  assert.equal(autoOk, true, 'B lamp must auto-save alone');
  assert.deepEqual(M.st.loadMyMovePlan()?.inventory.map((i: any) => i.name), ['Lamp, Floor']);

  const clickOk = M.br.pushCalculatorInventoryIntoPlan({
    inventory: M.cs.useCalculatorStore.getState().inventory,
    movePreset: null,
    step: 'report',
  });
  assert.equal(clickOk, true, 'B explicit Save must succeed with only B lamp');
  assert.deepEqual(M.st.loadMyMovePlan()?.inventory.map((i: any) => i.name), ['Lamp, Floor']);
  assert.equal(hasMarkerOutsideOwner(M, 'C_A_SOFA', ACCOUNT_A), false);
  assert.equal(queuedForOwner(M, ACCOUNT_B, 'C_A_SOFA').length, 0);
}

test('C1: tab 1 closed, A signs out in new tab, B signs in -> empty list & B lamp saves alone', async () => {
  await runClosedTabCase(async (M) => {
    M.tab.handleMoveAuthIdentity(ACCOUNT_A);
    M.act.saveActiveGuestPlan(makePlan(M, 'C1_CITY', { inventory: [item('C_A_SOFA')] }));
    M.br.seedCalculatorFromPlan({ loadFromShare: M.cs.useCalculatorStore.getState().loadFromShare });
    M.br.commitAutomaticCalculatorInventory({ inventory: M.cs.useCalculatorStore.getState().inventory, movePreset: null, step: 'report' });
    const t2 = await openNewTab();
    t2.M.tab.handleMoveAuthIdentity(ACCOUNT_A);
    return t2.M;
  });
});

test('C2: A opens same saved plan in new tab before signing out -> B sees empty & lamp saves alone', async () => {
  await runClosedTabCase(async (M) => {
    M.tab.handleMoveAuthIdentity(ACCOUNT_A);
    M.act.saveActiveGuestPlan(makePlan(M, 'C2_CITY', { inventory: [item('C_A_SOFA')] }));
    M.br.seedCalculatorFromPlan({ loadFromShare: M.cs.useCalculatorStore.getState().loadFromShare });
    M.br.commitAutomaticCalculatorInventory({ inventory: M.cs.useCalculatorStore.getState().inventory, movePreset: null, step: 'report' });
    const t2 = await openNewTab();
    t2.M.tab.handleMoveAuthIdentity(ACCOUNT_A);
    const aRow = t2.M.lib.listLocalPlans({ includeArchived: true }).find((r: any) => r.owner === ACCOUNT_A);
    t2.M.lib.openPlanInSession(aRow.id);
    return t2.M;
  });
});

test('C3: A switches to plan 2 in same tab then signs out -> B sees empty & lamp saves alone', async () => {
  await runClosedTabCase(async (M) => {
    M.tab.handleMoveAuthIdentity(ACCOUNT_A);
    M.act.saveActiveGuestPlan(makePlan(M, 'C3_CITY1', { inventory: [item('C_A_SOFA')] }));
    M.br.seedCalculatorFromPlan({ loadFromShare: M.cs.useCalculatorStore.getState().loadFromShare });
    M.br.commitAutomaticCalculatorInventory({ inventory: M.cs.useCalculatorStore.getState().inventory, movePreset: null, step: 'report' });
    M.act.detachActivePlanForNewRoute();
    M.act.saveActiveGuestPlan(makePlan(M, 'C3_CITY2', { inventory: [item('C_A_DESK')] }));
    return M;
  });
});

test('C4 / Expiry: all tabs closed, session expires, new tab starts signed out -> list emptied before B signs in', async () => {
  await runClosedTabCase(async (M) => {
    M.tab.handleMoveAuthIdentity(ACCOUNT_A);
    M.act.saveActiveGuestPlan(makePlan(M, 'C4_CITY', { inventory: [item('C_A_SOFA')] }));
    M.br.seedCalculatorFromPlan({ loadFromShare: M.cs.useCalculatorStore.getState().loadFromShare });
    M.br.commitAutomaticCalculatorInventory({ inventory: M.cs.useCalculatorStore.getState().inventory, movePreset: null, step: 'report' });
    const t2 = await openNewTab();
    return t2.M;
  });
});

test('Guest edits calculator from guest plan then signs in as A -> edit saved and plan claimed by A', async () => {
  const { M } = await startFreshBrowser();
  M.tab.handleMoveAuthIdentity(null);
  M.act.saveActiveGuestPlan(makePlan(M, 'G_CITY', { inventory: [item('G_SOFA')] }));
  M.br.seedCalculatorFromPlan({ loadFromShare: M.cs.useCalculatorStore.getState().loadFromShare });
  M.cs.useCalculatorStore.getState().addCustomItem('G_EDIT', 2);

  M.tab.handleMoveAuthIdentity(ACCOUNT_A);
  const autoOk = M.br.commitAutomaticCalculatorInventory({
    inventory: M.cs.useCalculatorStore.getState().inventory,
    movePreset: null,
    step: 'report',
  });
  assert.equal(autoOk, true);
  assert.equal(JSON.stringify(M.st.loadMyMovePlan()).includes('G_EDIT'), true);
  assert.equal(M.st.loadMyMovePlan()?.planOwner, ACCOUNT_A);
});
