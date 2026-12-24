/**
 * Extra mounted tests written by SUPASEC (JSDOM + esbuild):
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
  export { seedCalculatorFromPlan, commitAutomaticCalculatorInventory } from '@/lib/my-move-plan/calculator-bridge';
  export { useCalculatorStore } from '@/store/calculator-store';
  export { EMPTY_PLAN_STATE } from '@/lib/my-move-plan/types';
  import { createElement, act } from 'react';
  import { createRoot } from 'react-dom/client';
  export { createElement, act, createRoot };
`;

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';


const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';
const place = (city: string, stateCode: string) => ({ label: `${city}, ${stateCode}`, city, stateCode });
const CALC = "export { MovingCalculatorClient } from '@/components/moving-calculator/moving-calculator-client';" + COMMON;
const names = (list: any) => Array.from(list ?? [], (i: any) => i.name as string);

async function calculatorPage(run: (ctx: { win: any; api: any; tick: (ms?: number) => Promise<void>; open: () => Promise<any>; plan: (city: string, items: string[]) => any }) => Promise<void>) {
  const { dom, win, api } = await mountBundle(CALC, 'https://example.test/moving-calculator?fromPlan=1');
  try {
    const tick = (ms = 40) => api.act(async () => { await new Promise((r) => setTimeout(r, ms)); });
    const open = async () => {
      const el = win.document.createElement('div');
      win.document.body.appendChild(el);
      const root = api.createRoot(el);
      await api.act(async () => { root.render(api.createElement(api.MovingCalculatorClient, {})); });
      await tick(900);
      return root;
    };
    const plan = (city: string, items: string[]) => ({
      ...api.EMPTY_PLAN_STATE, step: 'report', fromPlace: place(city, 'NJ'), toPlace: place('Miami', 'FL'),
      inventory: items.map((name) => ({ id: name, name, volume: 3, quantity: 1 })), updatedAt: new Date().toISOString(),
    });
    await run({ win, api, tick, open, plan });
  } finally { dom.window.close(); }
}

test('Upgrade: a calculator list stored by the live version is still there after the release', async () => {
  await calculatorPage(async ({ win, api }) => {
    win.localStorage.setItem('move-calculator-inventory', JSON.stringify({
      state: { inventory: [{ id: 'x', name: 'OLD_SOFA', volume: 3, quantity: 1 }], mode: 'room', movePreset: null, onboardingDismissed: true }, version: 2 }));
    await api.useCalculatorStore.persist.rehydrate();
    assert.deepEqual(names(api.useCalculatorStore.getState().inventory), ['OLD_SOFA']);
  });
});

test('Changed mark ends with the account: guest list, A in and out, B saves nothing of it without a change', async () => {
  await calculatorPage(async ({ api, plan }) => {
    api.handleMoveAuthIdentity(null);
    api.useCalculatorStore.getState().addCustomItem('GUEST_DESK', 2);
    api.handleMoveAuthIdentity(ACCOUNT_A);
    api.handleMoveAuthIdentity(null);
    api.handleMoveAuthIdentity(ACCOUNT_B);
    api.saveActiveGuestPlan(plan('Trenton', ['B_BED']));
    // What the calculator page's own timer runs.
    api.commitAutomaticCalculatorInventory({ inventory: api.useCalculatorStore.getState().inventory, movePreset: null, step: 'report' });
    assert.deepEqual(names(api.loadMyMovePlan()?.inventory), ['B_BED']);
  });
});

test('Changed mark ends with the page: plan 1 list is not written into plan 2 when nothing was changed', async () => {
  await calculatorPage(async ({ api, open, plan, tick }) => {
    api.handleMoveAuthIdentity(ACCOUNT_A);
    api.saveActiveGuestPlan(plan('Newark', ['ONE_SOFA']));
    const root = await open();
    await api.act(async () => { api.useCalculatorStore.getState().addCustomItem('ONE_CHAIR', 2); });
    await tick(900);
    assert.equal(names(api.loadMyMovePlan()?.inventory).includes('ONE_CHAIR'), true, 'control: the change is saved to plan 1');
    await api.act(async () => { root.unmount(); });
    api.saveActiveGuestPlan(plan('Trenton', []), { forceNew: true });
    const again = await open();
    assert.deepEqual(names(api.loadMyMovePlan()?.inventory), [], 'plan 2 must stay as it was');
    await api.act(async () => { again.unmount(); });
  });
});

test('Mounted wizard: an empty screen does not overwrite a plan the tab received after it opened', async () => {
  const { dom, win, api } = await mountBundle(
    "export { MyMovePlanWizard } from '@/components/my-move-plan/my-move-plan-wizard';" + COMMON, 'https://example.test/');
  try {
    const tick = (ms = 40) => api.act(async () => { await new Promise((r) => setTimeout(r, ms)); });
    api.handleMoveAuthIdentity(ACCOUNT_A);
    const root = api.createRoot(win.document.getElementById('root'));
    await api.act(async () => { root.render(api.createElement(api.MyMovePlanWizard, {})); });
    await tick(100);
    api.saveActiveGuestPlan({ ...api.EMPTY_PLAN_STATE, step: 'report', fromPlace: place('Newark', 'NJ'), toPlace: place('Miami', 'FL'),
      inventory: [{ id: 'KEEP', name: 'KEEP_SOFA', volume: 3, quantity: 1 }], updatedAt: new Date().toISOString() }, { forceNew: true });
    const id = api.listLocalPlans({ includeArchived: true })[0].id;
    await api.act(async () => { win.dispatchEvent(new win.Event('focus')); });
    await tick(200);
    const row = api.listLocalPlans({ includeArchived: true }).find((r: any) => r.id === id);
    assert.deepEqual(names(row?.plan.inventory), ['KEEP_SOFA']);
    assert.equal((win.document.body.textContent || '').includes('Your move report is ready'), true);
    await api.act(async () => { root.unmount(); });
  } finally { dom.window.close(); }
});
