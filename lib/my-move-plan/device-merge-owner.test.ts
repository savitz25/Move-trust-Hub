/**
 * "Save data from this device?" and account-owned calculator lists (R13.4).
 * A list whose stored source owner is an account already belongs to that account's saved plan.
 * It is not loose device data, while the sign-in check is pending or after it.
 * Guest and unlabelled lists are still offered. Outcomes are read from storage and the payload only.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import * as esbuild from 'esbuild';

const REPO = process.cwd();
const JSDOM_DIR = process.env.MTH_T16_JSDOM || '/workspace/tmp/cos-020-retry/node_modules/jsdom';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const KEY = 'move-calculator-inventory';

const ENTRY = `
  export { handleMoveAuthIdentity } from '@/lib/my-move-plan/account-tab';
  export { saveActiveGuestPlan } from '@/lib/my-move-plan/active-plan';
  export { seedCalculatorFromPlan } from '@/lib/my-move-plan/calculator-bridge';
  export { useCalculatorStore } from '@/store/calculator-store';
  export { EMPTY_PLAN_STATE } from '@/lib/my-move-plan/types';
  export { markIdentityCheckPending } from '@/lib/my-move-plan/plan-owner';
  export { getLocalMergePayload, hasLocalDataToMerge, clearLocalMergeStorage } from '@/lib/save-my-move/local-merge';
`;

async function page() {
  const plugin: esbuild.Plugin = {
    name: 'stubs',
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.path === 'entry' || args.path === 'server-only') return { path: args.path, namespace: 'stub' };
        if (args.path.startsWith('@/')) return build.resolve('./' + args.path.slice(2), { resolveDir: REPO, kind: args.kind });
        return undefined;
      });
      build.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ contents: args.path === 'entry' ? ENTRY : 'export {};', loader: 'tsx', resolveDir: REPO }));
    },
  };
  const built = await esbuild.build({
    absWorkingDir: REPO, entryPoints: ['entry'], bundle: true, write: false, format: 'iife', globalName: 'MTH',
    platform: 'browser', plugins: [plugin], logLevel: 'silent',
  });
  const req = createRequire(path.join(JSDOM_DIR, 'package.json'));
  const { JSDOM } = req('jsdom');
  const dom = new JSDOM('<!doctype html>', { url: 'https://example.test/', runScripts: 'dangerously' });
  const win = dom.window as any;
  const s = win.document.createElement('script');
  s.textContent = built.outputFiles[0].text;
  win.document.body.appendChild(s);
  win.sessionStorage.setItem('mth-identity-checked', '1');
  return { dom, win, M: win.MTH };
}

function plan(M: any, city: string, itemName: string) {
  return {
    ...M.EMPTY_PLAN_STATE,
    step: 'report',
    fromPlace: { label: city + ', NJ', city, stateCode: 'NJ' },
    toPlace: { label: 'Miami, FL', city: 'Miami', stateCode: 'FL' },
    inventory: [{ id: itemName, name: itemName, volume: 3, quantity: 1 }],
    updatedAt: new Date().toISOString(),
  };
}

const offered = (M: any) => (M.getLocalMergePayload().inventory?.inventory ?? []).map((i: any) => i.name);
const storedNames = (win: any) => {
  const raw = win.localStorage.getItem(KEY);
  if (!raw) return null;
  return (JSON.parse(raw)?.state?.inventory ?? []).map((i: any) => i.name);
};
const storedOwner = (win: any) => {
  const raw = win.localStorage.getItem(KEY);
  return raw ? JSON.parse(raw)?.state?.inventorySource?.owner ?? null : null;
};

/** A opens the calculator from A's saved plan, then the browser is closed and opened again: the check is pending. */
async function accountListThenNewPage() {
  const p = await page();
  p.M.handleMoveAuthIdentity(A);
  p.M.saveActiveGuestPlan(plan(p.M, 'A_CITY', 'A_SOFA'));
  p.M.seedCalculatorFromPlan({ loadFromShare: p.M.useCalculatorStore.getState().loadFromShare });
  assert.equal(storedOwner(p.win), A, 'setup: stored list belongs to A');
  p.win.sessionStorage.clear();
  p.M.markIdentityCheckPending();
  return p;
}

test('R13.4: A account-owned list is not offered by the device dialog while the sign-in check is pending', async () => {
  const p = await accountListThenNewPage();
  try {
    assert.equal(offered(p.M).length, 0, 'pending: dialog payload hands over A list: ' + offered(p.M).join(','));
    assert.equal(p.M.hasLocalDataToMerge(), false, 'pending: dialog would open for A list');
  } finally { p.dom.window.close(); }
});

test('R13.4: A account-owned list is not offered after A\'s own check ends, and a merge does not delete it', async () => {
  const p = await accountListThenNewPage();
  try {
    p.M.handleMoveAuthIdentity(A);
    assert.equal(storedOwner(p.win), A, 'setup: list still belongs to A after A check');
    assert.equal(Array.from(offered(p.M)).join(','), Array.from([]).join(','), 'after A check: dialog payload hands over A list');
    p.M.clearLocalMergeStorage();
    assert.equal(Array.from(storedNames(p.win)).join(','), Array.from(['A_SOFA']).join(','), 'merge deleted an account-owned list it did not offer');
    assert.equal(storedOwner(p.win), A, 'merge changed the owner of the account list');
  } finally { p.dom.window.close(); }
});

test('R13.4: after B\'s check ends, nothing of A is offered', async () => {
  const p = await accountListThenNewPage();
  try {
    p.M.handleMoveAuthIdentity(B);
    assert.equal(Array.from(offered(p.M).filter((n: string) => n.startsWith('A_'))).join(','), Array.from([]).join(','), 'after B check: A list offered');
  } finally { p.dom.window.close(); }
});

test('Control: a guest list from a guest plan is still offered, and a guest merge still clears it', async () => {
  const p = await page();
  try {
    p.M.handleMoveAuthIdentity(null);
    p.M.saveActiveGuestPlan(plan(p.M, 'G_CITY', 'G_SOFA'));
    p.M.seedCalculatorFromPlan({ loadFromShare: p.M.useCalculatorStore.getState().loadFromShare });
    p.win.sessionStorage.clear();
    p.M.markIdentityCheckPending();
    assert.equal(Array.from(offered(p.M)).join(','), Array.from(['G_SOFA']).join(','), 'pending: guest list not offered');
    p.M.handleMoveAuthIdentity(B);
    assert.equal(Array.from(offered(p.M)).join(','), Array.from(['G_SOFA']).join(','), 'after B check: guest list not offered');
    p.M.clearLocalMergeStorage();
    assert.equal(storedNames(p.win), null, 'guest merge did not clear the offered guest list');
  } finally { p.dom.window.close(); }
});

test('Control: a version-2 list with no source is still offered, and a merge still clears it', async () => {
  const p = await page();
  try {
    p.win.localStorage.setItem(KEY, JSON.stringify({
      state: { inventory: [{ id: 'v2-1', name: 'V2_SOFA', volume: 3, quantity: 1 }], mode: 'room', movePreset: null },
      version: 2,
    }));
    p.win.sessionStorage.clear();
    p.M.markIdentityCheckPending();
    assert.equal(Array.from(offered(p.M)).join(','), Array.from(['V2_SOFA']).join(','), 'pending: unlabelled list not offered');
    assert.equal(p.M.hasLocalDataToMerge(), true, 'unlabelled list does not open dialog');
    p.M.clearLocalMergeStorage();
    assert.equal(storedNames(p.win), null, 'merge did not clear the offered unlabelled list');
  } finally { p.dom.window.close(); }
});
