/**
 * Two ways an account's calculator list could still pass to the next person.
 * R13.3: Undo kept the account's items after a preset replaced its list.
 * R13.4: "Save this inventory" sent the list on screen while the sign-in check was running.
 * The real store and the real button run in a jsdom page. The server action is replaced by a recorder.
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

const STUBS = new Map<string, string>([
  ['server-only', 'export {};'],
  ['sonner', "const rec = (kind) => (...a) => { (window.__toasts = window.__toasts || []).push({ kind, args: a }); }; export const toast = Object.assign(rec('default'), { success: rec('success'), error: rec('error'), message: rec('message'), info: rec('info') });"],
  ['@/actions/save-my-move', 'export async function saveInventoryAction(input) { (window.__sent = window.__sent || []).push(input); return { ok: true }; }'],
  ['@/components/ga-events', 'export function trackSaveMyMoveInventory() {}'],
  ['@/components/save-my-move/save-my-move-provider', "export function useSaveMyMove() { return { user: { id: 'signed-in' }, loading: false, requireAuth: () => true }; }"],
]);

const ENTRY = `
  export { handleMoveAuthIdentity } from '@/lib/my-move-plan/account-tab';
  export { saveActiveGuestPlan } from '@/lib/my-move-plan/active-plan';
  export { seedCalculatorFromPlan } from '@/lib/my-move-plan/calculator-bridge';
  export { markIdentityCheckPending } from '@/lib/my-move-plan/plan-owner';
  export { EMPTY_PLAN_STATE } from '@/lib/my-move-plan/types';
  export { useCalculatorStore } from '@/store/calculator-store';
  export { SaveInventoryButton } from '@/components/save-my-move/save-inventory-button';
  import { createElement, act } from 'react';
  import { createRoot } from 'react-dom/client';
  export { createElement, act, createRoot };
`;

let bundled: Promise<string> | null = null;
function bundle(): Promise<string> {
  bundled ??= esbuild.build({
    absWorkingDir: REPO, entryPoints: ['entry'], bundle: true, write: false, format: 'iife', globalName: 'MTH',
    platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"' }, logLevel: 'silent',
    plugins: [{
      name: 'stubs',
      setup(build) {
        build.onResolve({ filter: /.*/ }, async (args) => {
          if (args.path === 'entry' || STUBS.has(args.path)) return { path: args.path, namespace: 'stub' };
          if (args.path.startsWith('@/')) return build.resolve('./' + args.path.slice(2), { resolveDir: REPO, kind: args.kind });
          return undefined;
        });
        build.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({
          contents: args.path === 'entry' ? ENTRY : STUBS.get(args.path) ?? '', loader: 'tsx', resolveDir: REPO,
        }));
      },
    }],
  }).then((built) => built.outputFiles[0].text);
  return bundled;
}

async function page(viewer: string | null, itemName: string) {
  const { JSDOM } = createRequire(path.join(JSDOM_DIR, 'package.json'))('jsdom');
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test/moving-calculator', runScripts: 'dangerously', pretendToBeVisual: true });
  const win = dom.window as any;
  win.IS_REACT_ACT_ENVIRONMENT = true;
  win.process = { env: {} };
  win.MessageChannel = class {
    port1: any = { onmessage: null, postMessage: (data: any) => setTimeout(() => this.port2.onmessage?.({ data }), 0) };
    port2: any = { onmessage: null, postMessage: (data: any) => setTimeout(() => this.port1.onmessage?.({ data }), 0) };
  };
  win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  win.fetch = async () => ({ ok: false, json: async () => null });
  const script = win.document.createElement('script');
  script.textContent = await bundle();
  win.document.body.appendChild(script);
  const M = win.MTH;
  win.sessionStorage.setItem('mth-identity-checked', '1');
  M.handleMoveAuthIdentity(viewer);
  M.saveActiveGuestPlan({
    ...M.EMPTY_PLAN_STATE, step: 'report',
    fromPlace: { label: 'Newark, NJ', city: 'Newark', stateCode: 'NJ' },
    toPlace: { label: 'Miami, FL', city: 'Miami', stateCode: 'FL' },
    inventory: [{ id: 's', name: itemName, volume: 3, quantity: 1 }], updatedAt: new Date().toISOString(),
  });
  const store = () => M.useCalculatorStore.getState();
  M.seedCalculatorFromPlan({ loadFromShare: store().loadFromShare });
  const root = M.createRoot(win.document.getElementById('root'));
  const Host = () => {
    const s = M.useCalculatorStore();
    return M.createElement(M.SaveInventoryButton, { inventory: s.inventory, mode: s.mode, movePreset: s.movePreset, totalVolume: 3 });
  };
  await M.act(async () => { root.render(M.createElement(Host)); });
  const press = async () => {
    const button = win.document.querySelector('button');
    if (button) await M.act(async () => { button.click(); });
    return Boolean(button);
  };
  const sent = () => JSON.stringify(win.__sent ?? []);
  return { win, M, store, press, sent, close: () => win.close() };
}

for (const next of [null, B]) {
  test('R13.3: A picks a preset, then ' + (next ? 'B signs in' : 'A signs out') + ' -> Undo cannot bring A items back', async () => {
    const p = await page(A, 'A_SOFA');
    try {
      await p.M.act(async () => { p.store().loadPreset('scratch'); });
      assert.ok(JSON.stringify(p.store().undoStack).includes('A_SOFA'), 'setup: Undo holds A list');
      await p.M.act(async () => { p.M.handleMoveAuthIdentity(next); });
      await p.M.act(async () => { p.store().undo(); });
      assert.equal(JSON.stringify(p.store().inventory).includes('A_SOFA'), false, 'Undo brought A_SOFA back on screen');
      assert.equal(String(p.win.localStorage.getItem(KEY)).includes('A_SOFA'), false, 'Undo wrote A_SOFA to storage');
    } finally { p.close(); }
  });
}

test('R13.4: "Save this inventory" sends nothing of A while the sign-in check runs, even if another tab already emptied storage', async () => {
  const p = await page(A, 'A_SOFA');
  try {
    // Another tab emptied the stored list and this tab missed it, for example while it was in Chrome's memory.
    p.win.localStorage.removeItem(KEY);
    p.M.markIdentityCheckPending();
    assert.equal(await p.press(), true, 'setup: button on screen');
    assert.equal(p.sent().includes('A_SOFA'), false, 'A list was sent while the check was running');
    await p.M.act(async () => { p.M.handleMoveAuthIdentity(B); });
    await p.press();
    assert.equal(p.sent().includes('A_SOFA'), false, 'A list was sent after B was confirmed');
  } finally { p.close(); }
});

test('Control: A can save after the check confirms A, and A keeps Undo', async () => {
  const p = await page(A, 'A_SOFA');
  try {
    await p.M.act(async () => { p.store().addCustomItem('A_LAMP', 2); });
    p.M.markIdentityCheckPending();
    await p.M.act(async () => { p.M.handleMoveAuthIdentity(A); });
    assert.ok(p.store().undoStack.length > 0, 'the same person lost Undo');
    await p.press();
    assert.ok(p.sent().includes('A_SOFA'), 'A could not save after the check');
  } finally { p.close(); }
});

test('Control: a guest who signs in keeps Undo and can save the guest list', async () => {
  const p = await page(null, 'G_SOFA');
  try {
    await p.M.act(async () => { p.store().addCustomItem('G_LAMP', 2); });
    await p.M.act(async () => { p.M.handleMoveAuthIdentity(A); });
    assert.ok(p.store().undoStack.length > 0, 'the guest lost Undo at sign-in');
    await p.press();
    assert.ok(p.sent().includes('G_SOFA'), 'the guest list could not be saved after sign-in');
  } finally { p.close(); }
});
