/**
 * Other open tabs and the calculator list (R13.3).
 * Two same-origin windows: the parent page is tab 1, a same-origin iframe is tab 2.
 * They share localStorage contents, so jsdom itself delivers the browser `storage` event.
 * No storage event is dispatched by hand. The real calculator store is bundled into each
 * window, and the real MovingCalculatorClient is mounted in tab 2.
 * Outcomes are read from the screen, the store state and localStorage only.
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
  ['next/link', "import { createElement } from 'react'; export default function Link(props) { const { href, children, ...rest } = props; return createElement('a', { href: typeof href === 'string' ? href : '#', ...rest }, children); }"],
  ['next/navigation', "export function useSearchParams() { return new URLSearchParams(window.location.search); } export function useRouter() { return { push(h) { (window.__pushed = window.__pushed || []).push(h); }, replace(h) {}, refresh() {}, prefetch() {} }; } export function usePathname() { return window.location.pathname; }"],
  ['server-only', 'export {};'],
  ['sonner', "const rec = (kind) => (...a) => { (window.__toasts = window.__toasts || []).push({ kind, args: a }); }; const t = Object.assign(rec('default'), { success: rec('success'), error: rec('error'), message: rec('message'), info: rec('info') }); export const toast = t; export function Toaster() { return null; }"],
  ['@/components/save-my-move/save-my-move-provider', "export function useSaveMyMove() { return { user: null, loading: false, openSaveModal() {}, saveAndContinue: async () => {}, enabled: true }; }"],
]);

const ENTRY = `
  export { MovingCalculatorClient } from '@/components/moving-calculator/moving-calculator-client';
  export { handleMoveAuthIdentity } from '@/lib/my-move-plan/account-tab';
  export { saveActiveGuestPlan } from '@/lib/my-move-plan/active-plan';
  export { seedCalculatorFromPlan } from '@/lib/my-move-plan/calculator-bridge';
  export { useCalculatorStore } from '@/store/calculator-store';
  export { EMPTY_PLAN_STATE } from '@/lib/my-move-plan/types';
  import { createElement, act } from 'react';
  import { createRoot } from 'react-dom/client';
  export { createElement, act, createRoot };
`;

let bundled: Promise<string> | null = null;
function bundle(): Promise<string> {
  if (bundled) return bundled;
  bundled = (async () => {
    const plugin: esbuild.Plugin = {
      name: 'stubs',
      setup(build) {
        build.onResolve({ filter: /.*/ }, async (args) => {
          if (args.path === 'entry' || STUBS.has(args.path)) return { path: args.path, namespace: 'stub' };
          if (args.path.startsWith('@/')) return build.resolve('./' + args.path.slice(2), { resolveDir: REPO, kind: args.kind });
          return undefined;
        });
        build.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({
          contents: args.path === 'entry' ? ENTRY : STUBS.get(args.path) ?? '',
          loader: 'tsx',
          resolveDir: REPO,
        }));
      },
    };
    const built = await esbuild.build({
      absWorkingDir: REPO, entryPoints: ['entry'], bundle: true, write: false, format: 'iife', globalName: 'MTH',
      platform: 'browser', jsx: 'automatic', plugins: [plugin], loader: { '.css': 'empty', '.png': 'empty', '.svg': 'empty' },
      define: { 'process.env.NODE_ENV': '"development"' }, logLevel: 'silent',
    });
    return built.outputFiles[0].text;
  })();
  return bundled;
}

function JSDOMClass() {
  const req = createRequire(path.join(JSDOM_DIR, 'package.json'));
  return req('jsdom').JSDOM;
}

function prep(win: any, source: string) {
  win.IS_REACT_ACT_ENVIRONMENT = true;
  win.process = { env: {} };
  class TaskChannel {
    port1: any; port2: any;
    constructor() {
      const make = (peer: 'port1' | 'port2') => ({
        onmessage: null,
        postMessage: (data: any) => { setTimeout(() => { const h = (this as any)[peer].onmessage; if (h) h({ data }); }, 0); },
      });
      this.port1 = make('port2');
      this.port2 = make('port1');
    }
  }
  win.MessageChannel = TaskChannel;
  win.Request = win.Request || class Request {};
  win.Response = win.Response || class Response {};
  win.Headers = win.Headers || class Headers {};
  win.matchMedia = win.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  win.scrollTo = () => {};
  win.HTMLElement.prototype.scrollIntoView = () => {};
  win.fetch = async () => ({ ok: false, json: async () => null });
  const s = win.document.createElement('script');
  s.textContent = source;
  win.document.body.appendChild(s);
  return win.MTH;
}

const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));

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

type Opts = { owner?: 'account' | 'guest' | 'none'; frozen?: boolean };

async function twoTabs(opts: Opts = {}) {
  const source = await bundle();
  const JSDOM = JSDOMClass();
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {
    url: 'https://example.test/moving-calculator?fromPlan=1', pretendToBeVisual: true, runScripts: 'dangerously',
  });
  const w1 = dom.window as any;
  const T1 = prep(w1, source);
  const owner = opts.owner ?? 'account';
  w1.sessionStorage.setItem('mth-identity-checked', '1');
  if (owner === 'account') {
    T1.handleMoveAuthIdentity(A);
    T1.saveActiveGuestPlan(plan(T1, 'A_CITY', 'A_SOFA'));
    T1.seedCalculatorFromPlan({ loadFromShare: T1.useCalculatorStore.getState().loadFromShare });
  } else if (owner === 'guest') {
    T1.handleMoveAuthIdentity(null);
    T1.saveActiveGuestPlan(plan(T1, 'G_CITY', 'G_SOFA'));
    T1.seedCalculatorFromPlan({ loadFromShare: T1.useCalculatorStore.getState().loadFromShare });
  } else {
    // A list stored by the live version: store version 2, no source.
    T1.handleMoveAuthIdentity(null);
    w1.localStorage.setItem(KEY, JSON.stringify({
      state: { inventory: [{ id: 'v2-1', name: 'V2_SOFA', volume: 3, quantity: 1 }], mode: 'room', movePreset: null, onboardingDismissed: true, selectedRoom: 'Living Room' },
      version: 2,
    }));
  }
  const frame = w1.document.createElement('iframe');
  w1.document.body.appendChild(frame);
  const w2 = frame.contentWindow;
  w2.document.body.innerHTML = '<div id="root"></div>';
  // A frozen tab is modelled by holding back the storage listeners the bundle registers.
  const held: any[] = [];
  const origAdd = w2.addEventListener.bind(w2);
  if (opts.frozen) {
    w2.addEventListener = (type: string, fn: any, o: any) => {
      if (type === 'storage') { held.push(fn); return; }
      return origAdd(type, fn, o);
    };
  }
  const T2 = prep(w2, source);
  w2.addEventListener = origAdd;
  w2.sessionStorage.setItem('mth-identity-checked', '1');
  if (owner === 'account') w2.sessionStorage.setItem('mth-active-account-partition', A);
  const root2 = T2.createRoot(w2.document.getElementById('root'));
  await T2.act(async () => { root2.render(T2.createElement(T2.MovingCalculatorClient, {})); });
  await tick(500);

  const state2 = () => T2.useCalculatorStore.getState();
  const names2 = () => state2().inventory.map((i: any) => i.name);
  const screen2 = () => String(w2.document.body.textContent || '');
  const stored = () => {
    const raw = w1.localStorage.getItem(KEY);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  };
  const storedNames = () => (stored()?.state?.inventory ?? []).map((i: any) => i.name);
  const storedOwner = () => stored()?.state?.inventorySource?.owner ?? null;
  /** Press the Undo action of the toast tab 2 showed for its last change, as a person would. */
  const pressUndo = async () => {
    const toasts: any[] = w2.__toasts || [];
    const withUndo = [...toasts].reverse().find((t) => t.args?.[1]?.action?.label === 'Undo');
    if (withUndo) await T2.act(async () => { withUndo.args[1].action.onClick(); });
    else throw new Error('no Undo toast was shown in tab 2');
    await tick(100);
    return Boolean(withUndo);
  };
  /** Type a custom item into the real calculator in tab 2 and press Add, which opens the Undo toast. */
  const editTab2 = async (name: string) => {
    const inputs = [...w2.document.querySelectorAll('input[aria-label="Custom item name"]')] as any[];
    const input = inputs.find((el) => el.offsetParent !== null) ?? inputs[0];
    if (!input) throw new Error('custom item input not found in tab 2');
    const setter = Object.getOwnPropertyDescriptor(w2.HTMLInputElement.prototype, 'value')!.set!;
    await T2.act(async () => {
      setter.call(input, name);
      input.dispatchEvent(new w2.Event('input', { bubbles: true }));
    });
    const buttons = [...w2.document.querySelectorAll('button')] as any[];
    const add = buttons.find((b) => /^(Add|Add custom item)$/.test(String(b.textContent || '').trim()) && !b.disabled);
    if (!add) throw new Error('Add button not found in tab 2');
    await T2.act(async () => { add.click(); });
    await tick(800);
    if (!state2().inventory.some((i: any) => i.name === name)) throw new Error('tab 2 UI edit did not add ' + name);
  };
  return { dom, w1, w2, T1, T2, held, state2, names2, screen2, stored, storedNames, storedOwner, pressUndo, editTab2, close: () => dom.window.close() };
}

function noneOfA(t: Awaited<ReturnType<typeof twoTabs>>, when: string) {
  const screen = t.screen2();
  assert.equal(screen.includes('A_SOFA'), false, when + ': A_SOFA still on tab 2 screen');
  assert.equal(screen.includes('A_TAB2_EDIT'), false, when + ': A_TAB2_EDIT still on tab 2 screen');
  assert.equal(t.names2().some((n: string) => n.startsWith('A_')), false, when + ': tab 2 state still has A items: ' + t.names2().join(','));
  const undo = t.state2().undoStack.flat().map((i: any) => i.name);
  assert.equal(undo.some((n: string) => n.startsWith('A_')), false, when + ': tab 2 undo still has A items');
}

test('R13.3: A signs out in tab 1 -> tab 2 screen, state, undo and storage lose A list without reload; Undo in tab 2 brings nothing back', async () => {
  const t = await twoTabs();
  try {
    assert.equal(t.screen2().includes('A_SOFA'), true, 'setup: tab 2 shows A list');
    await t.editTab2('A_TAB2_EDIT');
    assert.equal(t.state2().undoStack.length > 0, true, 'setup: tab 2 has undo history');
    t.T1.handleMoveAuthIdentity(null);
    await tick(300);
    noneOfA(t, 'after tab 1 sign-out');
    assert.deepEqual(t.storedNames().filter((n: string) => n.startsWith('A_')), [], 'after tab 1 sign-out: storage still has A items');
    await t.pressUndo();
    noneOfA(t, 'after Undo in tab 2');
    assert.deepEqual(t.storedNames().filter((n: string) => n.startsWith('A_')), [], 'after Undo in tab 2: A items written back to storage');
    await t.pressUndo();
    noneOfA(t, 'after second Undo in tab 2');
    assert.deepEqual(t.storedNames().filter((n: string) => n.startsWith('A_')), [], 'after second Undo: A items written back to storage');
  } finally { t.close(); }
});

test('R13.3: tab 1 signs out and a guest starts a new list before tab 2 handles the queued events -> tab 2 has none of A, new list kept', async () => {
  const t = await twoTabs();
  try {
    await t.editTab2('A_TAB2_EDIT');
    t.T1.handleMoveAuthIdentity(null);
    t.T1.useCalculatorStore.getState().addCustomItem('GUEST_LAMP', 2);
    await tick(300);
    noneOfA(t, 'queued order');
    assert.equal(t.storedNames().includes('GUEST_LAMP'), true, 'queued order: guest list erased from storage');
    assert.equal(t.storedNames().some((n: string) => n.startsWith('A_')), false, 'queued order: A items in storage');
    await t.pressUndo();
    noneOfA(t, 'queued order after Undo');
    assert.equal(t.storedNames().includes('GUEST_LAMP'), true, 'queued order after Undo: guest list erased');
  } finally { t.close(); }
});

test('R13.3: tab 1 signs out, tab 2 reacts, then a guest starts a new list in tab 1 -> tab 2 keeps none of A, new list kept', async () => {
  const t = await twoTabs();
  try {
    await t.editTab2('A_TAB2_EDIT');
    t.T1.handleMoveAuthIdentity(null);
    await tick(300);
    t.T1.useCalculatorStore.getState().addCustomItem('GUEST_LAMP', 2);
    await tick(300);
    noneOfA(t, 'guest list after release');
    assert.equal(t.storedNames().includes('GUEST_LAMP'), true, 'guest list after release: guest list erased from storage');
    await t.pressUndo();
    noneOfA(t, 'guest list after release, Undo');
    assert.equal(t.storedNames().includes('GUEST_LAMP'), true, 'Undo erased the guest list');
  } finally { t.close(); }
});

test('R13.3: tab 1 signs out and B signs in and starts a list -> tab 2 has none of A and B list kept', async () => {
  const t = await twoTabs();
  try {
    await t.editTab2('A_TAB2_EDIT');
    t.T1.handleMoveAuthIdentity(null);
    t.T1.handleMoveAuthIdentity(B);
    t.T1.useCalculatorStore.getState().addCustomItem('B_LAMP', 2);
    await tick(300);
    noneOfA(t, 'B list');
    assert.equal(t.storedNames().includes('B_LAMP'), true, 'B list erased from storage');
    await t.pressUndo();
    noneOfA(t, 'B list after Undo');
    assert.equal(t.storedNames().includes('B_LAMP'), true, 'Undo erased B list');
  } finally { t.close(); }
});

test('R13.3: calculator key removed outright in tab 1 -> tab 2 screen, state and undo lose A list; Undo writes nothing of A', async () => {
  const t = await twoTabs();
  try {
    await t.editTab2('A_TAB2_EDIT');
    t.w1.localStorage.removeItem(KEY);
    await tick(300);
    noneOfA(t, 'key removed');
    await t.pressUndo();
    noneOfA(t, 'key removed, Undo');
    assert.deepEqual(t.storedNames().filter((n: string) => n.startsWith('A_')), [], 'key removed, Undo: A items written back');
  } finally { t.close(); }
});

test('R13.3 missed event: frozen tab 2, tab 1 signs out, tab 2 sign-in check ends signed out -> tab 2 releases; Undo brings nothing back', async () => {
  const t = await twoTabs({ frozen: true });
  try {
    await t.editTab2('A_TAB2_EDIT');
    t.T1.handleMoveAuthIdentity(null);
    await tick(300);
    assert.equal(t.names2().includes('A_SOFA'), true, 'setup: frozen tab 2 did not get the event');
    t.T2.handleMoveAuthIdentity(null);
    await tick(100);
    noneOfA(t, 'frozen, check ends signed out');
    await t.pressUndo();
    noneOfA(t, 'frozen, check ends signed out, Undo');
    assert.deepEqual(t.storedNames().filter((n: string) => n.startsWith('A_')), [], 'frozen Undo wrote A items back');
  } finally { t.close(); }
});

test('R13.3 missed event: frozen tab 2, tab 1 signs out and B signs in, tab 2 check ends as B -> tab 2 releases', async () => {
  const t = await twoTabs({ frozen: true });
  try {
    await t.editTab2('A_TAB2_EDIT');
    t.T1.handleMoveAuthIdentity(null);
    t.T1.handleMoveAuthIdentity(B);
    await tick(300);
    t.T2.handleMoveAuthIdentity(B);
    await tick(100);
    noneOfA(t, 'frozen, check ends as B');
    await t.pressUndo();
    noneOfA(t, 'frozen, check ends as B, Undo');
  } finally { t.close(); }
});

test('R13.3 missed event: frozen tab 2, tab 1 signs out, guest starts a list, tab 2 check ends signed out -> tab 2 takes the guest list, guest list kept', async () => {
  const t = await twoTabs({ frozen: true });
  try {
    await t.editTab2('A_TAB2_EDIT');
    t.T1.handleMoveAuthIdentity(null);
    t.T1.useCalculatorStore.getState().addCustomItem('GUEST_LAMP', 2);
    await tick(300);
    t.T2.handleMoveAuthIdentity(null);
    await tick(100);
    noneOfA(t, 'frozen, guest list, check ends');
    assert.equal(t.storedNames().includes('GUEST_LAMP'), true, 'guest list erased from storage');
    await t.pressUndo();
    noneOfA(t, 'frozen, guest list, Undo');
    assert.equal(t.storedNames().includes('GUEST_LAMP'), true, 'Undo erased guest list');
  } finally { t.close(); }
});

test('Control: A edits the list in tab 1 -> tab 2 screen is not changed by that edit', async () => {
  const t = await twoTabs();
  try {
    const before = t.names2().join(',');
    t.T1.useCalculatorStore.getState().addCustomItem('A_TAB1_EDIT', 2);
    await tick(300);
    assert.equal(t.names2().join(','), before, 'ordinary edit in tab 1 changed tab 2');
    assert.equal(t.names2().includes('A_SOFA'), true, 'tab 2 lost A list');
    assert.equal(t.storedNames().includes('A_TAB1_EDIT'), true, 'tab 1 edit not stored');
  } finally { t.close(); }
});

for (const kind of ['guest', 'none'] as const) {
  const label = kind === 'guest' ? 'guest list' : 'version-2 list with no source';
  const marker = kind === 'guest' ? 'G_SOFA' : 'V2_SOFA';
  test('Control: ' + label + ' in tab 2 is untouched when another tab signs an account out and when a check ends', async () => {
    const t = await twoTabs({ owner: kind });
    try {
      assert.equal(t.names2().includes(marker), true, 'setup: tab 2 shows ' + marker);
      const before = t.names2().join(',');
      // Another tab signs an account out: its sign-out does not touch a guest or unlabelled list.
      t.T1.handleMoveAuthIdentity(A);
      t.T1.handleMoveAuthIdentity(null);
      await tick(300);
      assert.equal(t.names2().join(','), before, label + ': changed by sign-out in tab 1');
      t.T2.handleMoveAuthIdentity(null);
      await tick(100);
      assert.equal(t.names2().join(','), before, label + ': changed by end of check signed out');
      t.T2.handleMoveAuthIdentity(B);
      await tick(100);
      assert.equal(t.names2().join(','), before, label + ': changed by end of check as B');
      assert.equal(t.screen2().includes(marker), true, label + ': gone from screen');
    } finally { t.close(); }
  });

  test('Control: ' + label + ' in tab 2 stays on screen when the calculator key is removed in tab 1', async () => {
    const t = await twoTabs({ owner: kind });
    try {
      assert.equal(t.names2().includes(marker), true, 'setup: tab 2 shows ' + marker);
      const before = t.names2().join(',');
      t.w1.localStorage.removeItem(KEY);
      await tick(300);
      assert.equal(t.names2().join(','), before, label + ': changed by removed key');
    } finally { t.close(); }
  });
}
