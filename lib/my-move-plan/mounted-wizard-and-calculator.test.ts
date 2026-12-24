/**
 * Mounted real React component tests (JSDOM + esbuild):
 * 1. Real MyMovePlanWizard: A reopens own saved plan and focuses -> stays on report with items intact (F1/F2).
 * 2. Real MovingCalculatorClient: A reopens plan, opens calculator, adds item -> auto-saves into plan (F4).
 * 3. Real SaveInventoryToPlanButton (G3): refused save shows error toast and does not navigate; real save navigates.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import * as esbuild from 'esbuild';

const REPO = process.cwd();
const JSDOM_DIR = process.env.MTH_T16_JSDOM || '/workspace/tmp/cos-020-retry/node_modules/jsdom';

const STUBS = new Map<string, string>([
  ['next/link', "import { createElement } from 'react'; export default function Link(props) { const { href, children, ...rest } = props; return createElement('a', { href: typeof href === 'string' ? href : '#', ...rest }, children); }"],
  ['next/navigation', "export function useSearchParams() { return new URLSearchParams(window.location.search); } export function useRouter() { return { push(h) { (window.__pushed = window.__pushed || []).push(h); }, replace(h) { (window.__pushed = window.__pushed || []).push(h); }, refresh() {}, prefetch() {} }; } export function usePathname() { return window.location.pathname; }"],
  ['server-only', 'export {};'],
  ['sonner', "const rec = (kind) => (...a) => { (window.__toasts = window.__toasts || []).push({ kind, args: a }); }; const t = Object.assign(rec('default'), { success: rec('success'), error: rec('error'), message: rec('message'), info: rec('info') }); export const toast = t; export function Toaster() { return null; }"],
  ['@/components/save-my-move/save-my-move-provider', "export function useSaveMyMove() { return { user: null, loading: false, openSaveModal() {}, saveAndContinue: async () => {}, enabled: true }; }"],
]);

async function mountBundle(entryCode: string, url: string) {
  const plugin: esbuild.Plugin = {
    name: 'stubs',
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.path === 'entry' || STUBS.has(args.path)) return { path: args.path, namespace: 'stub' };
        if (args.path.startsWith('@/')) return build.resolve('./' + args.path.slice(2), { resolveDir: REPO, kind: args.kind });
        return undefined;
      });
      build.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({
        contents: args.path === 'entry' ? entryCode : STUBS.get(args.path) ?? '',
        loader: 'tsx',
        resolveDir: REPO,
      }));
    },
  };
  const built = await esbuild.build({
    absWorkingDir: REPO,
    entryPoints: ['entry'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'MTH',
    platform: 'browser',
    jsx: 'automatic',
    plugins: [plugin],
    loader: { '.css': 'empty', '.png': 'empty', '.svg': 'empty' },
    define: { 'process.env.NODE_ENV': '"development"' },
    logLevel: 'silent',
  });
  const req = createRequire(path.join(JSDOM_DIR, 'package.json'));
  const { JSDOM } = req('jsdom');
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {
    url,
    pretendToBeVisual: true,
    runScripts: 'dangerously',
  });
  const win = dom.window as any;
  win.IS_REACT_ACT_ENVIRONMENT = true;
  win.process = { env: {} };
  class TaskChannel {
    port1: any; port2: any;
    constructor() {
      const make = (peer: 'port1' | 'port2') => ({
        onmessage: null,
        postMessage: (data: any) => {
          setTimeout(() => { const h = (this as any)[peer].onmessage; if (h) h({ data }); }, 0);
        },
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
  const script = win.document.createElement('script');
  script.textContent = built.outputFiles[0].text;
  win.document.body.appendChild(script);
  return { dom, win, api: win.MTH };
}

const COMMON = `
  export { handleMoveAuthIdentity } from '@/lib/my-move-plan/account-tab';
  export { openPlanInSession, listLocalPlans, snapshotSessionPlanToLibrary } from '@/lib/my-move-plan/plan-library';
  export { saveActiveGuestPlan } from '@/lib/my-move-plan/active-plan';
  export { loadMyMovePlan } from '@/lib/my-move-plan/storage';
  export { markIdentityCheckPending } from '@/lib/my-move-plan/plan-owner';
  export { seedCalculatorFromPlan } from '@/lib/my-move-plan/calculator-bridge';
  export { useCalculatorStore } from '@/store/calculator-store';
  export { EMPTY_PLAN_STATE } from '@/lib/my-move-plan/types';
  import { createElement, act } from 'react';
  import { createRoot } from 'react-dom/client';
  export { createElement, act, createRoot };
`;

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';

test('Mounted MyMovePlanWizard: A reopens own saved plan and focuses -> stays on report with items intact', async () => {
  const { dom, win, api } = await mountBundle(
    "export { MyMovePlanWizard } from '@/components/my-move-plan/my-move-plan-wizard';" + COMMON,
    'https://example.test/',
  );
  try {
    const tick = (ms = 40) => api.act(async () => { await new Promise((r) => setTimeout(r, ms)); });
    const plan = {
      ...api.EMPTY_PLAN_STATE,
      step: 'report',
      fromPlace: { label: 'Newark, NJ', city: 'Newark', stateCode: 'NJ' },
      toPlace: { label: 'Miami, FL', city: 'Miami', stateCode: 'FL' },
      inventory: [{ id: 'W_SOFA', name: 'W_SOFA', volume: 3, quantity: 1 }],
      updatedAt: new Date().toISOString(),
    };
    api.handleMoveAuthIdentity(ACCOUNT_A);
    api.saveActiveGuestPlan(plan);
    const id = api.listLocalPlans({ includeArchived: true })[0].id;
    api.handleMoveAuthIdentity(null);
    api.handleMoveAuthIdentity(ACCOUNT_A);
    api.openPlanInSession(id);

    const root = api.createRoot(win.document.getElementById('root'));
    await api.act(async () => { root.render(api.createElement(api.MyMovePlanWizard, {})); });
    await tick(100);
    await api.act(async () => { win.dispatchEvent(new win.Event('focus')); });
    await tick(100);

    const bodyText = win.document.body.textContent || '';
    assert.equal(bodyText.includes('Your move report is ready'), true, 'reopened wizard must stay on report after focus');
    assert.equal(bodyText.includes('Step 1 · Plan'), false, 'wizard must not reset to Step 1');
    const row = api.listLocalPlans({ includeArchived: true }).find((r: any) => r.id === id);
    assert.deepEqual(Array.from(row?.plan.inventory ?? [], (i: any) => i.name), ['W_SOFA'], 'saved plan inventory must stay intact');
    await api.act(async () => { root.unmount(); });
  } finally {
    dom.window.close();
  }
});

test('Mounted MovingCalculatorClient: A reopens plan, opens calculator, adds item -> auto-saves into plan', async () => {
  const { dom, win, api } = await mountBundle(
    "export { MovingCalculatorClient } from '@/components/moving-calculator/moving-calculator-client';" + COMMON,
    'https://example.test/moving-calculator?fromPlan=1',
  );
  try {
    const tick = (ms = 40) => api.act(async () => { await new Promise((r) => setTimeout(r, ms)); });
    const plan = {
      ...api.EMPTY_PLAN_STATE,
      step: 'report',
      fromPlace: { label: 'Newark, NJ', city: 'Newark', stateCode: 'NJ' },
      toPlace: { label: 'Miami, FL', city: 'Miami', stateCode: 'FL' },
      inventory: [{ id: 'MC_SOFA', name: 'MC_SOFA', volume: 3, quantity: 1 }],
      updatedAt: new Date().toISOString(),
    };
    api.handleMoveAuthIdentity(ACCOUNT_A);
    api.saveActiveGuestPlan(plan);
    const id = api.listLocalPlans({ includeArchived: true })[0].id;
    api.handleMoveAuthIdentity(null);
    api.handleMoveAuthIdentity(ACCOUNT_A);
    api.openPlanInSession(id);

    const root = api.createRoot(win.document.getElementById('root'));
    await api.act(async () => { root.render(api.createElement(api.MovingCalculatorClient, {})); });
    await tick(250);
    await api.act(async () => { api.useCalculatorStore.getState().addCustomItem('MC_CHAIR', 5); });
    await tick(1000);

    const names = (api.loadMyMovePlan()?.inventory ?? []).map((i: any) => i.name);
    assert.equal(names.includes('MC_CHAIR'), true, 'added chair must auto-save into reopened plan');
    await api.act(async () => { root.unmount(); });
  } finally {
    dom.window.close();
  }
});

test('Mounted SaveInventoryToPlanButton (G3): refused save shows error & stays; real save shows success & navigates', async () => {
  const { dom, win, api } = await mountBundle(
    "export { SaveInventoryToPlanButton } from '@/components/moving-calculator/save-inventory-to-plan';" + COMMON,
    'https://example.test/moving-calculator',
  );
  try {
    const plan = {
      ...api.EMPTY_PLAN_STATE,
      step: 'report',
      fromPlace: { label: 'Newark, NJ', city: 'Newark', stateCode: 'NJ' },
      toPlace: { label: 'Miami, FL', city: 'Miami', stateCode: 'FL' },
      inventory: [{ id: 'BTN_SOFA', name: 'BTN_SOFA', volume: 3, quantity: 1 }],
      updatedAt: new Date().toISOString(),
    };
    api.handleMoveAuthIdentity(ACCOUNT_A);
    api.saveActiveGuestPlan(plan);
    api.seedCalculatorFromPlan({ loadFromShare: api.useCalculatorStore.getState().loadFromShare });
    const inv = api.useCalculatorStore.getState().inventory;

    const root = api.createRoot(win.document.getElementById('root'));
    await api.act(async () => {
      root.render(api.createElement(api.SaveInventoryToPlanButton, { inventory: inv, movePreset: null }));
    });
    const btn = win.document.querySelector('[data-save-inventory="my-move"]');
    assert.ok(btn, 'save button must render');

    // Refused save while identity check is pending on an account-owned list
    api.markIdentityCheckPending();
    await api.act(async () => { btn.click(); });
    assert.equal((win.__pushed ?? []).length, 0, 'refused save must not navigate');
    assert.equal((win.__toasts ?? []).some((t: any) => t.kind === 'error'), true, 'refused save must show error toast');
    assert.equal((win.__toasts ?? []).some((t: any) => t.kind === 'success'), false, 'refused save must not show success toast');

    // Real save after check finishes
    win.__toasts = [];
    win.__pushed = [];
    api.handleMoveAuthIdentity(ACCOUNT_A);
    await api.act(async () => { btn.click(); });
    assert.deepEqual(Array.from(win.__pushed ?? []), ['/my-move'], 'real save must navigate to /my-move');
    assert.equal((win.__toasts ?? []).some((t: any) => t.kind === 'success'), true, 'real save must show success toast');
    await api.act(async () => { root.unmount(); });
  } finally {
    dom.window.close();
  }
});
