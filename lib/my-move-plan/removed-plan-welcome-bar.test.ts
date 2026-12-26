/**
 * N27 renders the real homepage welcome bar.
 * It uses the same jsdom setup as T16. It is not skipped.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const jsdomRoot = process.env.MTH_T16_JSDOM;
const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';
const TAB_KEY = 'mth-my-move-plan-v1';
const LIBRARY_KEY = 'mth-my-move-plans-library-v1';
const PARTITION_KEY = 'mth-active-account-partition';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const STUBS = new Map<string, string>([
  [
    '@/actions/move-plans',
    `let next = { plans: [], accountId: null };
     export function setWelcomeCloud(value) { next = value; }
     export async function listCloudMovePlansAction() { return next; }`,
  ],
  [
    'next/link',
    `import { createElement } from 'react';
     export default function Link(props) { return createElement('a', { href: props.href }, props.children); }`,
  ],
  ['lucide-react', `export function X() { return null; }`],
]);

const ENTRY = `
  export { HomeWelcomeBackBar } from '@/components/home/home-welcome-back-bar';
  export { handleMoveAuthIdentity } from '@/lib/my-move-plan/account-tab';
  export { setWelcomeCloud } from '@/actions/move-plans';
  import { createElement, act } from 'react';
  import { createRoot } from 'react-dom/client';
  export { createElement, act, createRoot };
`;

type CloudPlan = {
  id: string;
  plan: ReturnType<typeof cityPlan>;
  archived: boolean;
  updated_at: string;
};

type BarApi = {
  HomeWelcomeBackBar: () => unknown;
  handleMoveAuthIdentity: (next: string | null) => void;
  setWelcomeCloud: (value: { plans: CloudPlan[]; accountId: string | null }) => void;
  createElement: (type: unknown, props: unknown) => unknown;
  act: (fn: () => Promise<void> | void) => Promise<void>;
  createRoot: (el: unknown) => { render: (node: unknown) => void; unmount: () => void };
};

function cityPlan(city: string) {
  return {
    step: 'route',
    fromPlace: { label: `${city}, MN`, city, stateCode: 'MN' },
    toPlace: null,
    drivingMiles: null,
    shortlist: [],
    preset: null,
    inventory: [],
    quoteChecks: [],
    updatedAt: '2026-12-24T12:00:00.000Z',
  };
}

function libraryRow(id: string, city: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    name: city,
    createdAt: '2026-12-24T12:00:00.000Z',
    updatedAt: '2026-12-24T12:00:00.000Z',
    archived: false,
    readiness: 10,
    plan: cityPlan(city),
    ...extra,
  };
}

async function buildBundle(): Promise<string> {
  const outfile = path.join(tmpdir(), 'b4-023-welcome-bar.js');
  const plugin: esbuild.Plugin = {
    name: 'n27-stubs',
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.path === 'n27-entry' || STUBS.has(args.path)) {
          return { path: args.path, namespace: 'n27' };
        }
        if (args.path.startsWith('@/')) {
          return build.resolve('./' + args.path.slice(2), {
            resolveDir: repoRoot,
            kind: args.kind,
          });
        }
        return undefined;
      });
      build.onLoad({ filter: /.*/, namespace: 'n27' }, (args) => ({
        contents: args.path === 'n27-entry' ? ENTRY : STUBS.get(args.path) ?? '',
        loader: 'tsx',
        resolveDir: repoRoot,
      }));
    },
  };
  await esbuild.build({
    absWorkingDir: repoRoot,
    entryPoints: ['n27-entry'],
    bundle: true,
    outfile,
    format: 'iife',
    globalName: 'N27Bar',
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

async function mount(source: string) {
  if (!jsdomRoot) {
    throw new Error('Set MTH_T16_JSDOM to a jsdom install outside this repo. N27 must run.');
  }
  const require = createRequire(path.join(jsdomRoot, 'package.json'));
  const { JSDOM } = require('jsdom') as {
    JSDOM: new (html: string, opts?: { url?: string; pretendToBeVisual?: boolean; runScripts?: 'dangerously' }) => {
      window: Window & { N27Bar?: BarApi; process?: { env: Record<string, string> } };
    };
  };
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {
    url: 'https://example.test/',
    pretendToBeVisual: true,
    runScripts: 'dangerously',
  });
  const win = dom.window;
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
  (win as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  win.process = { env: {} };
  const script = win.document.createElement('script');
  script.textContent = source;
  win.document.body.appendChild(script);
  const api = win.N27Bar;
  if (!api) throw new Error('N27 bundle did not load');
  const container = win.document.getElementById('root');
  if (!container) throw new Error('N27 root is missing');
  const root = api.createRoot(container);
  return {
    win,
    api,
    route: () => container.querySelector('[data-welcome-back-route]')?.textContent ?? '',
    libraryRaw: () => win.localStorage.getItem(LIBRARY_KEY),
    render: async () => {
      await api.act(async () => {
        root.render(api.createElement(api.HomeWelcomeBackBar, null));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    },
    pageshow: async () => {
      await api.act(async () => {
        const PageEvent = (win as unknown as { Event: new (type: string) => Event }).Event;
        win.dispatchEvent(new PageEvent('pageshow'));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    },
    identity: async (next: string | null) => {
      await api.act(async () => {
        api.handleMoveAuthIdentity(next);
        await new Promise((resolve) => setTimeout(resolve, 0));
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

test('N27a: a saved guest plan is shown after load and pageshow', async () => {
  const source = await buildBundle();
  const bar = await mount(source);
  try {
    bar.win.localStorage.setItem(LIBRARY_KEY, JSON.stringify([libraryRow('guest-duluth', 'Duluth', { owner: 'guest' })]));
    await bar.render();
    assert.equal(bar.route().includes('Duluth'), true);
    await bar.pageshow();
    assert.equal(bar.route().includes('Duluth'), true);
  } finally {
    await bar.unmount();
  }
});

test('N27a: a saved unlabelled plan is shown after load and pageshow', async () => {
  const source = await buildBundle();
  const bar = await mount(source);
  try {
    bar.win.localStorage.setItem(LIBRARY_KEY, JSON.stringify([libraryRow('open-boise', 'Boise')]));
    await bar.render();
    assert.equal(bar.route().includes('Boise'), true);
    await bar.pageshow();
    assert.equal(bar.route().includes('Boise'), true);
  } finally {
    await bar.unmount();
  }
});

test('N27b: unlabelled tab copy, no saved plan, same-account sign-in drops the bar without focus', async () => {
  const source = await buildBundle();
  const bar = await mount(source);
  try {
    bar.win.sessionStorage.setItem(PARTITION_KEY, ACCOUNT_A);
    bar.win.sessionStorage.setItem('mth-move-identity-checked', '1');
    bar.win.sessionStorage.setItem(TAB_KEY, JSON.stringify(cityPlan('Tampa')));
    await bar.render();
    assert.equal(bar.route().includes('Tampa'), true);
    await bar.identity(ACCOUNT_A);
    assert.equal(bar.route().includes('Tampa'), false);
  } finally {
    await bar.unmount();
  }
});

test('N27c: labelled tab copy is dropped on pageshow after sign-out, without focus', async () => {
  const source = await buildBundle();
  const bar = await mount(source);
  try {
    const plan = { ...cityPlan('Omaha'), planOwner: ACCOUNT_A };
    bar.win.sessionStorage.setItem(PARTITION_KEY, ACCOUNT_A);
    bar.win.sessionStorage.setItem('mth-move-identity-checked', '1');
    bar.win.sessionStorage.setItem(TAB_KEY, JSON.stringify(plan));
    await bar.render();
    assert.equal(bar.route().includes('Omaha'), true);
    bar.win.sessionStorage.removeItem(PARTITION_KEY);
    bar.win.document.cookie = 'sb-test-auth-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    await bar.pageshow();
    assert.equal(bar.route().includes('Omaha'), false);
  } finally {
    await bar.unmount();
  }
});

test('N27c: a route from A account list is dropped on pageshow after sign-out, without focus', async () => {
  const source = await buildBundle();
  const bar = await mount(source);
  try {
    bar.win.sessionStorage.setItem(PARTITION_KEY, ACCOUNT_A);
    bar.win.document.cookie = 'sb-test-auth-token=1';
    bar.api.setWelcomeCloud({
      plans: [{ id: 'cloud-reno', plan: cityPlan('Reno'), archived: false, updated_at: '2026-12-24T12:00:00.000Z' }],
      accountId: ACCOUNT_A,
    });
    await bar.render();
    assert.equal(bar.route().includes('Reno'), true);
    bar.win.sessionStorage.removeItem(PARTITION_KEY);
    bar.win.document.cookie = 'sb-test-auth-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    await bar.pageshow();
    assert.equal(bar.route().includes('Reno'), false);
  } finally {
    await bar.unmount();
  }
});

test('N27d: a synced plan with no owner and a plan labelled A stay hidden and unchanged', async () => {
  const source = await buildBundle();
  const bar = await mount(source);
  try {
    const raw = JSON.stringify([
      libraryRow('synced-fresno', 'Fresno', { cloudId: 'cloud-fresno' }),
      libraryRow('labelled-akron', 'Akron', { owner: ACCOUNT_A }),
    ]);
    bar.win.localStorage.setItem(LIBRARY_KEY, raw);
    await bar.render();
    assert.equal(bar.route().includes('Fresno'), false);
    assert.equal(bar.route().includes('Akron'), false);
    assert.equal(bar.libraryRaw(), raw);
    bar.win.sessionStorage.setItem(PARTITION_KEY, ACCOUNT_B);
    await bar.pageshow();
    assert.equal(bar.route().includes('Fresno'), false);
    assert.equal(bar.route().includes('Akron'), false);
    assert.equal(bar.libraryRaw(), raw);
  } finally {
    await bar.unmount();
  }
});
