/**
 * T16 mounts the real My Move dashboard. Sign-in, server actions, the browser
 * Supabase client, and the child cards are stubbed. The load count is the
 * real getMyMoveDashboardData calls.
 *
 * Set MTH_T16_JSDOM to a jsdom install outside this repo. Without it, T16 is
 * skipped and does not pass.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import type { MyMoveDashboardPayload } from '@/lib/save-my-move/dashboard-types';

const jsdomRoot = process.env.MTH_T16_JSDOM;
const skipReason = jsdomRoot
  ? false
  : 'Set MTH_T16_JSDOM to a jsdom install outside this repo. T16 mounts MyMoveDashboard and must not pass without it.';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';
const WARNING = 'Cloud plans unavailable. Tools on this device still work.';
const OBSERVE_MS = 5000;

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

type DashboardUser = { id: string; email: string };
type NextFn = () => Promise<MyMoveDashboardPayload | null>;
type Bridge = { calls: number[]; next: NextFn };
type Act = (fn: () => Promise<void> | void) => Promise<void>;
type SetAuth = (user: DashboardUser | null, loading?: boolean) => void;
type Mounted = {
  act: Act;
  setAuth: SetAuth;
  setNext: (next: NextFn) => void;
  calls: () => number;
  text: () => string;
  retry: () => { disabled: boolean; click: () => void } | null;
  render: (initialData: MyMoveDashboardPayload | null) => Promise<void>;
  unmount: () => Promise<void>;
};

const STUBS = new Map<string, string>([
  [
    '@/components/save-my-move/save-my-move-provider',
    `
      import { useSyncExternalStore } from 'react';
      const auth = { user: null, loading: false, listeners: new Set() };
      export function setDashboardAuth(user, loading = false) {
        auth.user = user;
        auth.loading = loading;
        for (const listener of auth.listeners) listener();
      }
      export function useSaveMyMove() {
        const user = useSyncExternalStore(
          (cb) => { auth.listeners.add(cb); return () => auth.listeners.delete(cb); },
          () => auth.user,
          () => auth.user,
        );
        return {
          user,
          loading: auth.loading,
          openSaveModal() {},
          markMoverUnsaved() {},
          savedMoverSlugs: new Set(),
        };
      }
    `,
  ],
  [
    '@/actions/save-my-move',
    `
      export async function getMyMoveDashboardData() {
        const bridge = globalThis.__t16;
        bridge.calls.push(Date.now());
        const result = await bridge.next();
        await new Promise((resolve) => setTimeout(resolve, 20));
        return result;
      }
      async function ok() { return { ok: true }; }
      export const deleteInventoryAction = ok;
      export const deleteComparisonAction = ok;
      export const removeSavedMoverAction = ok;
      export const saveInventoryAction = ok;
      export const updateMoverNotesAction = ok;
    `,
  ],
  [
    '@/actions/account',
    `
      async function ok() { return {}; }
      export const exportAccountDataAction = ok;
      export const deleteAccountAction = ok;
    `,
  ],
  [
    '@/lib/supabase/client',
    `
      export function createBrowserSupabaseClient() {
        return { auth: { signOut: async () => ({}) } };
      }
    `,
  ],
  [
    'next/link',
    `
      export default function Link(props) {
        return <a href={typeof props.href === 'string' ? props.href : '#'}>{props.children}</a>;
      }
    `,
  ],
  [
    '@/components/save-my-move/move-hq/inventory-card',
    `export function InventoryCard(props) { return <p>{props.name}</p>; }`,
  ],
  [
    '@/components/save-my-move/move-hq/mover-card',
    `export function MoverCard(props) { return <p>{props.companyName}</p>; }`,
  ],
  [
    '@/components/save-my-move/move-hq/move-hq-hero',
    `export function MoveHqHero() { return null; }`,
  ],
  [
    '@/components/save-my-move/move-hq/move-hq-quick-actions',
    `export function MoveHqQuickActions() { return null; }`,
  ],
  [
    '@/components/my-move-plan/my-move-reports',
    `export function MyMoveReports() { return null; }`,
  ],
  [
    '@/components/save-my-move/move-hq/move-hq-empty-state',
    `export function MoveHqEmptyState(props) { return <p>{props.title}</p>; }`,
  ],
  [
    '@/components/save-my-move/move-hq/comparison-card',
    `export function ComparisonCard() { return null; }`,
  ],
  [
    '@/components/save-my-move/move-hq/compare-bar',
    `export function CompareBar() { return null; }`,
  ],
  [
    '@/components/save-my-move/move-hq/settings-drawer',
    `export function SettingsDrawer() { return null; }`,
  ],
  [
    '@/lib/moving-calculator/pdf-export',
    `export function generateInventoryPdf() {}`,
  ],
  [
    'sonner',
    `export const toast = { error() {}, success() {}, message() {} };`,
  ],
  [
    '@/components/ga-events',
    `export function trackPdfDownloaded() {}`,
  ],
]);

const ENTRY = `
  export { MyMoveDashboard } from '@/components/save-my-move/my-move-dashboard';
  export { setDashboardAuth } from '@/components/save-my-move/save-my-move-provider';
  import { createElement, act } from 'react';
  import { createRoot } from 'react-dom/client';
  export { createElement, act, createRoot };
`;

function userOf(id: string): DashboardUser {
  return { id, email: id === ACCOUNT_A ? 'a@example.test' : 'b@example.test' };
}

function payload(id: string, warning?: string): MyMoveDashboardPayload {
  const name = id === ACCOUNT_A ? 'INV_A' : 'INV_B';
  return {
    user: { id, email: userOf(id).email },
    profile: null,
    inventories: [{
      id: name,
      name,
      inventory: [],
      mode: 'room',
      move_preset: null,
      total_volume: 40,
      total_items: 1,
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    }],
    movers: [],
    comparisons: [],
    companyNames: {},
    companySummaries: {},
    ...(warning ? { cloudSyncWarning: warning } : {}),
  };
}

async function buildBundle(): Promise<string> {
  const outfile = path.join(tmpdir(), 'b4-021-dashboard-reload.js');
  const plugin: esbuild.Plugin = {
    name: 't16-stubs',
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.path === 't16-entry' || STUBS.has(args.path)) {
          return { path: args.path, namespace: 't16' };
        }
        if (args.path.startsWith('@/')) {
          return build.resolve('./' + args.path.slice(2), {
            resolveDir: repoRoot,
            kind: args.kind,
          });
        }
        return undefined;
      });
      build.onLoad({ filter: /.*/, namespace: 't16' }, (args) => ({
        contents: args.path === 't16-entry' ? ENTRY : STUBS.get(args.path) ?? '',
        loader: 'tsx',
        resolveDir: repoRoot,
      }));
    },
  };
  await esbuild.build({
    absWorkingDir: repoRoot,
    entryPoints: ['t16-entry'],
    bundle: true,
    outfile,
    format: 'iife',
    globalName: 'T16Dash',
    platform: 'browser',
    jsx: 'automatic',
    plugins: [plugin],
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"development"' },
    logLevel: 'silent',
  });
  const fs = await import('node:fs');
  return fs.readFileSync(outfile, 'utf8');
}

type DashBundle = {
  MyMoveDashboard: (props: { initialData: MyMoveDashboardPayload | null }) => unknown;
  setDashboardAuth: SetAuth;
  createElement: (type: unknown, props: unknown) => unknown;
  act: Act;
  createRoot: (el: unknown) => { render: (node: unknown) => void; unmount: () => void };
};

async function mountDashboard(
  source: string,
  user: DashboardUser | null,
  initialData: MyMoveDashboardPayload | null,
  next: NextFn,
  deferRender = false,
): Promise<Mounted> {
  const require = createRequire(path.join(jsdomRoot ?? '', 'package.json'));
  const { JSDOM } = require('jsdom') as {
    JSDOM: new (html: string, opts?: { url?: string; pretendToBeVisual?: boolean; runScripts?: 'dangerously' }) => {
      window: Window & { __t16?: Bridge; T16Dash?: DashBundle; process?: { env: Record<string, string> } };
    };
  };
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {
    url: 'https://example.test/my-move',
    pretendToBeVisual: true,
    runScripts: 'dangerously',
  });
  const win = dom.window;
  const bridge: Bridge = { calls: [], next };
  win.__t16 = bridge;
  win.process = { env: {} };
  (win as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  class TaskChannel {
    port1: { onmessage: ((event: { data: unknown }) => void) | null; postMessage: (data: unknown) => void };
    port2: { onmessage: ((event: { data: unknown }) => void) | null; postMessage: (data: unknown) => void };
    constructor() {
      const make = (peer: 'port1' | 'port2') => ({
        onmessage: null as ((event: { data: unknown }) => void) | null,
        postMessage: (data: unknown) => {
          setTimeout(() => {
            const handler = this[peer].onmessage;
            if (handler) handler({ data });
          }, 0);
        },
      });
      this.port1 = make('port2');
      this.port2 = make('port1');
    }
  }
  (win as unknown as { MessageChannel: typeof TaskChannel }).MessageChannel = TaskChannel;
  const script = win.document.createElement('script');
  script.textContent = source;
  win.document.body.appendChild(script);
  const api = win.T16Dash;
  if (!api) throw new Error('T16 bundle did not load');
  const container = win.document.getElementById('root');
  if (!container) throw new Error('T16 root is missing');
  const root = api.createRoot(container);
  api.setDashboardAuth(user, false);
  if (!deferRender) {
    await api.act(async () => {
      root.render(api.createElement(api.MyMoveDashboard, { initialData }));
    });
  }
  return {
    act: api.act,
    setAuth: api.setDashboardAuth,
    setNext: (value) => {
      bridge.next = value;
    },
    calls: () => bridge.calls.length,
    text: () => container.textContent ?? '',
    retry: () => {
      const buttons = container.querySelectorAll('button');
      for (const button of buttons) {
        if ((button.textContent ?? '').replace(/\s+/g, ' ').trim() === 'Retry') {
          return button as unknown as { disabled: boolean; click: () => void };
        }
      }
      return null;
    },
    render: async (data) => {
      await api.act(async () => {
        root.render(api.createElement(api.MyMoveDashboard, { initialData: data }));
      });
    },
    unmount: async () => {
      await api.act(async () => {
        root.unmount();
      });
      win.close();
    },
  };
}

async function countFor(mounted: Mounted, action?: () => void): Promise<number> {
  const before = mounted.calls();
  const started = Date.now();
  if (action) {
    await mounted.act(async () => {
      action();
    });
  }
  while (Date.now() - started < OBSERVE_MS) {
    await mounted.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
  }
  return mounted.calls() - before;
}

test('T16: dashboard reload stops', { skip: skipReason, timeout: 180_000 }, async (t) => {
  const source = await buildBundle();

  await t.test('(a) Retry after a warning loads A once', async () => {
    const mounted = await mountDashboard(source, userOf(ACCOUNT_A), payload(ACCOUNT_A, WARNING), async () => payload(ACCOUNT_A));
    try {
      assert.equal(mounted.calls(), 0);
      assert.ok(mounted.retry(), 'Retry was not shown before the click');
      const requests = await countFor(mounted, () => mounted.retry()?.click());
      assert.equal(requests, 1);
      assert.equal(mounted.text().includes('INV_A'), true);
      assert.equal(mounted.text().includes('INV_B'), false);
    } finally {
      await mounted.unmount();
    }
  });

  await t.test('(b) Retry that keeps failing stops at two requests', async () => {
    const mounted = await mountDashboard(source, userOf(ACCOUNT_A), payload(ACCOUNT_A, WARNING), async () => null);
    try {
      const requests = await countFor(mounted, () => mounted.retry()?.click());
      assert.equal(requests, 2);
      assert.equal(mounted.text().includes(WARNING), true);
      assert.ok(mounted.retry(), 'Retry was not shown');
      assert.equal(mounted.retry()?.disabled, false);
      assert.equal(mounted.text().includes('Syncing cloud data'), false);
      assert.equal(mounted.text().includes('INV_B'), false);
    } finally {
      await mounted.unmount();
    }
  });

  await t.test('(c) another account is hidden, then Retry loads A', async () => {
    const mounted = await mountDashboard(source, userOf(ACCOUNT_A), null, async () => payload(ACCOUNT_B), true);
    try {
      const started = Date.now();
      await mounted.render(null);
      while (Date.now() - started < OBSERVE_MS) {
        await mounted.act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 40));
        });
      }
      const first = mounted.calls();
      assert.equal(first, 1);
      assert.equal(mounted.text().includes('INV_B'), false);
      assert.equal(mounted.text().includes(WARNING), true);
      assert.ok(mounted.retry(), 'Retry was not shown after the mismatch');
      assert.equal(mounted.text().includes('Syncing cloud data'), false);
      mounted.setNext(async () => payload(ACCOUNT_A));
      const second = await countFor(mounted, () => mounted.retry()?.click());
      assert.equal(second, 1);
      assert.equal(mounted.text().includes('INV_A'), true);
      assert.equal(mounted.text().includes('INV_B'), false);
    } finally {
      await mounted.unmount();
    }
  });

  await t.test('(d) Retry after a failed load loads A once', async () => {
    const mounted = await mountDashboard(source, userOf(ACCOUNT_A), null, async () => null);
    try {
      const started = Date.now();
      while (Date.now() - started < 3000 && !(mounted.text().includes(WARNING) && mounted.retry() && !mounted.retry()?.disabled)) {
        await mounted.act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 40));
        });
      }
      assert.ok(mounted.retry(), 'Retry was not shown after the failed load');
      assert.equal(mounted.text().includes(WARNING), true);
      mounted.setNext(async () => payload(ACCOUNT_A));
      const requests = await countFor(mounted, () => mounted.retry()?.click());
      assert.equal(requests, 1);
      assert.equal(mounted.text().includes('INV_A'), true);
      assert.equal(mounted.text().includes('INV_B'), false);
    } finally {
      await mounted.unmount();
    }
  });

  await t.test('(e) A, signed out, B, signed out, A', async () => {
    let who = ACCOUNT_A;
    const mounted = await mountDashboard(
      source,
      userOf(ACCOUNT_A),
      payload(ACCOUNT_A),
      async () => payload(who),
    );
    try {
      const steps: Array<{ id: string | null; marker: string | null }> = [
        { id: ACCOUNT_A, marker: 'INV_A' },
        { id: null, marker: null },
        { id: ACCOUNT_B, marker: 'INV_B' },
        { id: null, marker: null },
        { id: ACCOUNT_A, marker: 'INV_A' },
      ];
      for (const [index, step] of steps.entries()) {
        if (index > 0) {
          if (step.id) who = step.id;
          await mounted.act(async () => {
            mounted.setAuth(step.id ? userOf(step.id) : null, false);
          });
        }
        const requests = await countFor(mounted);
        assert.ok(requests <= 1, 'step ' + index + ' made ' + requests + ' requests');
        const text = mounted.text();
        if (step.marker === 'INV_A') {
          assert.equal(text.includes('INV_A'), true);
          assert.equal(text.includes('INV_B'), false);
        } else if (step.marker === 'INV_B') {
          assert.equal(text.includes('INV_B'), true);
          assert.equal(text.includes('INV_A'), false);
        } else {
          assert.equal(text.includes('INV_A'), false);
          assert.equal(text.includes('INV_B'), false);
        }
      }
    } finally {
      await mounted.unmount();
    }
  });
});
