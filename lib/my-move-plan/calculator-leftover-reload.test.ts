/**
 * Leftover tab copy after an untouched reload (Group 1L / Group 4 leftover, R13.3 and R13.4).
 * Tab 1 and tab 2 are two separate windows that share one localStorage, as two real tabs do.
 * Each tab keeps its own sessionStorage. A reload is modelled by starting a fresh window
 * with tab 2's sessionStorage copied over, which is what a browser reload keeps.
 * The real MovingCalculatorClient is mounted in tab 2. Outcomes are read from the screen,
 * the store, localStorage and the saved plans only.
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
  export { listLocalPlans, getActivePlanId } from '@/lib/my-move-plan/plan-library';
  export { seedCalculatorFromPlan, pushCalculatorInventoryIntoPlan } from '@/lib/my-move-plan/calculator-bridge';
  export { useCalculatorStore } from '@/store/calculator-store';
  export { EMPTY_PLAN_STATE } from '@/lib/my-move-plan/types';
  export { loadMyMovePlan } from '@/lib/my-move-plan/storage';
  export { getLocalMergePayload } from '@/lib/save-my-move/local-merge';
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
        build.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ contents: args.path === 'entry' ? ENTRY : STUBS.get(args.path) ?? '', loader: 'tsx', resolveDir: REPO }));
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
      const make = (peer: 'port1' | 'port2') => ({ onmessage: null, postMessage: (data: any) => { setTimeout(() => { const h = (this as any)[peer].onmessage; if (h) h({ data }); }, 0); } });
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
    inventory: [{ id: itemName, name: itemName, volume: 50, quantity: 1 }],
    updatedAt: new Date().toISOString(),
  };
}

function sessionOf(win: any): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < win.sessionStorage.length; i++) {
    const k = win.sessionStorage.key(i);
    out[k] = win.sessionStorage.getItem(k);
  }
  return out;
}

async function scenario(owner: 'account' | 'guest') {
  const source = await bundle();
  const JSDOM = JSDOMClass();
  const opts = { pretendToBeVisual: true, runScripts: 'dangerously' };
  const dom1 = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test/moving-calculator?fromPlan=1', ...opts });
  const w1 = dom1.window as any;
  const T1 = prep(w1, source);
  w1.sessionStorage.setItem('mth-identity-checked', '1');
  if (owner === 'account') {
    T1.handleMoveAuthIdentity(A);
    T1.saveActiveGuestPlan(plan(T1, 'A_CITY', 'A_PIANO'));
  } else {
    T1.handleMoveAuthIdentity(null);
    T1.saveActiveGuestPlan(plan(T1, 'G_CITY', 'G_PIANO'));
  }
  T1.seedCalculatorFromPlan({ loadFromShare: T1.useCalculatorStore.getState().loadFromShare });
  const tab1Session = sessionOf(w1);
  const sharedLocal = w1.localStorage;
  const doms: any[] = [dom1];

  async function openTab2(session: Record<string, string>) {
    const dom2 = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test/moving-calculator?fromPlan=1', ...opts });
    doms.push(dom2);
    const w2 = dom2.window as any;
    Object.defineProperty(w2, 'localStorage', { value: sharedLocal, configurable: true });
    for (const [k, v] of Object.entries(session)) w2.sessionStorage.setItem(k, v);
    const T2 = prep(w2, source);
    const root = T2.createRoot(w2.document.getElementById('root'));
    await T2.act(async () => { root.render(T2.createElement(T2.MovingCalculatorClient, {})); });
    await tick(1500);
    return { w2, T2 };
  }

  let tab2 = await openTab2(tab1Session);
  const reloadTab2 = async () => {
    const s = sessionOf(tab2.w2);
    tab2 = await openTab2(s);
  };
  const stored = () => {
    const raw = sharedLocal.getItem(KEY);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  };
  const view = () => ({
    screen: String(tab2.w2.document.body.textContent || ''),
    state: tab2.T2.useCalculatorStore.getState().inventory.map((i: any) => i.name) as string[],
    stateOwner: tab2.T2.useCalculatorStore.getState().inventorySource?.owner ?? null,
    stored: (stored()?.state?.inventory ?? []).map((i: any) => i.name) as string[],
    storedOwner: stored()?.state?.inventorySource?.owner ?? null,
    offered: (tab2.T2.getLocalMergePayload().inventory?.inventory ?? []).map((i: any) => i.name) as string[],
    rows: (tab2.T2.listLocalPlans({ includeArchived: true }) as any[]).map((r) => (r.owner ?? 'unlabelled') + ':' + (r.plan.inventory ?? []).map((i: any) => i.name).join(',')),
    tabCopy: (() => { const t = tab2.T2.loadMyMovePlan(); return t ? (t.planOwner ?? 'unlabelled') + ':' + (t.inventory ?? []).map((i: any) => i.name).join(',') : 'none'; })(),
  });
  return {
    T1,
    w1,
    get tab2() { return tab2; },
    reloadTab2,
    view,
    close: () => { for (const d of doms) d.window.close(); },
  };
}

function noPiano(v: ReturnType<Awaited<ReturnType<typeof scenario>>['view']>, when: string) {
  assert.equal(v.screen.includes('A_PIANO'), false, when + ': A_PIANO on tab 2 screen');
  assert.equal(v.state.includes('A_PIANO'), false, when + ': A_PIANO in tab 2 calculator state');
  assert.equal(v.stored.includes('A_PIANO'), false, when + ': A_PIANO written to calculator storage');
}

test('1L: A signs out in tab 1, tab 2 reloads untouched -> A piano stays off screen and out of storage, before and after tab 2 check ends signed out', async () => {
  const s = await scenario('account');
  try {
    assert.equal(s.view().screen.includes('A_PIANO'), true, 'setup: tab 2 shows A piano');
    s.T1.handleMoveAuthIdentity(null);
    await tick(300);
    await s.reloadTab2();
    noPiano(s.view(), 'after untouched reload');
    s.tab2.T2.handleMoveAuthIdentity(null);
    await tick(300);
    noPiano(s.view(), 'after tab 2 check ends signed out');
  } finally { s.close(); }
});

test('1L/4: after that reload, B signs in -> A piano not shown, not stored, not offered by "Save data from this device?", not saved to B by Return/Save', async () => {
  const s = await scenario('account');
  try {
    s.T1.handleMoveAuthIdentity(null);
    await tick(300);
    await s.reloadTab2();
    s.T1.handleMoveAuthIdentity(B);
    s.tab2.T2.handleMoveAuthIdentity(B);
    await tick(300);
    let v = s.view();
    noPiano(v, 'B signed in');
    assert.equal(v.offered.includes('A_PIANO'), false, 'B signed in: device dialog offers A_PIANO');
    const saved = s.tab2.T2.pushCalculatorInventoryIntoPlan({ inventory: s.tab2.T2.useCalculatorStore.getState().inventory, movePreset: null, step: 'report' });
    await tick(200);
    v = s.view();
    assert.equal(saved, false, 'Return/Save reported saved');
    assert.equal(v.rows.some((r: string) => r.startsWith(B) && r.includes('A_PIANO')), false, 'A_PIANO saved into B plan: ' + v.rows.join('|'));
    assert.equal(v.tabCopy.includes('A_PIANO'), false, 'A_PIANO written into B tab copy');
  } finally { s.close(); }
});

test('1L: A signs out in tab 1, a guest starts a plan in tab 1, tab 2 reloads -> guest list kept, not replaced by A piano, not relabelled A', async () => {
  const s = await scenario('account');
  try {
    s.T1.handleMoveAuthIdentity(null);
    await tick(300);
    s.T1.saveActiveGuestPlan(plan(s.T1, 'G_CITY', 'G_LAMP'));
    s.T1.seedCalculatorFromPlan({ loadFromShare: s.T1.useCalculatorStore.getState().loadFromShare });
    await s.reloadTab2();
    let v = s.view();
    noPiano(v, 'guest plan, after reload');
    assert.equal(v.stored.join(','), 'G_LAMP', 'guest list lost from storage');
    assert.equal(v.storedOwner, 'guest', 'guest list relabelled: ' + v.storedOwner);
    s.tab2.T2.handleMoveAuthIdentity(null);
    await tick(300);
    v = s.view();
    assert.equal(v.stored.join(','), 'G_LAMP', 'guest list lost when tab 2 check ends signed out');
    assert.equal(v.rows.includes('guest:G_LAMP'), true, 'guest saved row lost: ' + v.rows.join('|'));
  } finally { s.close(); }
});

test('Control: A still signed in, tab 2 reloads -> A piano stays, still labelled A', async () => {
  const s = await scenario('account');
  try {
    await s.reloadTab2();
    const v = s.view();
    assert.equal(v.screen.includes('A_PIANO'), true, 'A reload lost A piano on screen');
    assert.equal(v.stored.join(','), 'A_PIANO', 'A reload lost A piano in storage');
    assert.equal(v.storedOwner, A, 'A reload lost A owner label');
  } finally { s.close(); }
});

test('Control: guest, tab 2 reloads -> guest piano stays, still guest', async () => {
  const s = await scenario('guest');
  try {
    await s.reloadTab2();
    const v = s.view();
    assert.equal(v.screen.includes('G_PIANO'), true, 'guest reload lost guest piano on screen');
    assert.equal(v.stored.join(','), 'G_PIANO', 'guest reload lost guest piano in storage');
    assert.equal(v.storedOwner, 'guest', 'guest reload changed owner');
  } finally { s.close(); }
});
