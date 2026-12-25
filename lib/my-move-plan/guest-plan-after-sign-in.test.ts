/**
 * Reworded R14.3: a guest edits the list from the guest's plan, then signs in.
 * Sign-in alone does not hand the guest plan to the account. The guest edit stays on the
 * guest plan's saved row. The plan, its saved row and the list source go to the account on
 * the next real calculator change. Outcomes are read from storage only.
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

const ENTRY = `
  export { handleMoveAuthIdentity } from '@/lib/my-move-plan/account-tab';
  export { saveActiveGuestPlan } from '@/lib/my-move-plan/active-plan';
  export { listLocalPlans } from '@/lib/my-move-plan/plan-library';
  export { loadMyMovePlan } from '@/lib/my-move-plan/storage';
  export { seedCalculatorFromPlan, commitAutomaticCalculatorInventory, pushCalculatorInventoryIntoPlan } from '@/lib/my-move-plan/calculator-bridge';
  export { useCalculatorStore } from '@/store/calculator-store';
  export { EMPTY_PLAN_STATE } from '@/lib/my-move-plan/types';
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
  const built = await esbuild.build({ absWorkingDir: REPO, entryPoints: ['entry'], bundle: true, write: false, format: 'iife', globalName: 'MTH', platform: 'browser', plugins: [plugin], logLevel: 'silent' });
  const req = createRequire(path.join(JSDOM_DIR, 'package.json'));
  const { JSDOM } = req('jsdom');
  const dom = new JSDOM('<!doctype html>', { url: 'https://example.test/moving-calculator?fromPlan=1', runScripts: 'dangerously' });
  const win = dom.window as any;
  const s = win.document.createElement('script');
  s.textContent = built.outputFiles[0].text;
  win.document.body.appendChild(s);
  win.sessionStorage.setItem('mth-identity-checked', '1');
  return { dom, win, M: win.MTH };
}

const names = (items: any) => Array.from(items ?? [], (i: any) => i.name).join(',');
const rows = (M: any) => Array.from(M.listLocalPlans({ includeArchived: true }) as any[], (r: any) => (r.owner ?? 'unlabelled') + ':' + names(r.plan.inventory));
const storedSourceOwner = (win: any) => {
  const raw = win.localStorage.getItem('move-calculator-inventory');
  return raw ? JSON.parse(raw)?.state?.inventorySource?.owner ?? null : null;
};

async function guestEdited() {
  const p = await page();
  const M = p.M;
  M.handleMoveAuthIdentity(null);
  M.saveActiveGuestPlan({
    ...M.EMPTY_PLAN_STATE, step: 'report',
    fromPlace: { label: 'G_CITY, NJ', city: 'G_CITY', stateCode: 'NJ' },
    toPlace: { label: 'Miami, FL', city: 'Miami', stateCode: 'FL' },
    inventory: [{ id: 's', name: 'G_SOFA', volume: 3, quantity: 1 }],
    updatedAt: new Date().toISOString(),
  });
  M.seedCalculatorFromPlan({ loadFromShare: M.useCalculatorStore.getState().loadFromShare });
  M.useCalculatorStore.getState().addCustomItem('GUEST_EDIT', 2);
  const ok = M.commitAutomaticCalculatorInventory({ inventory: M.useCalculatorStore.getState().inventory, movePreset: null, step: 'report' });
  assert.equal(ok, true, 'setup: guest edit autosaved');
  assert.equal(rows(M).join('|'), 'guest:G_SOFA,GUEST_EDIT', 'setup: guest edit on guest row');
  return p;
}

for (const [who, id] of [['A', A], ['B', B]] as const) {
  test('Control, reworded R14.3: guest edit kept after sign-in as ' + who + '; plan, row and source stay guest until the next real change, then go to ' + who, async () => {
    const p = await guestEdited();
    try {
      const M = p.M;
      M.handleMoveAuthIdentity(id);
      assert.equal(names(M.useCalculatorStore.getState().inventory), 'G_SOFA,GUEST_EDIT', 'guest edit lost on sign-in');
      assert.equal(M.loadMyMovePlan()?.planOwner, 'guest', 'sign-in alone changed the plan owner');
      assert.equal(rows(M).join('|'), 'guest:G_SOFA,GUEST_EDIT', 'sign-in alone changed the saved row, or lost the edit');
      assert.equal(storedSourceOwner(p.win), 'guest', 'sign-in alone changed the list source');
      M.useCalculatorStore.getState().addCustomItem('AFTER_SIGNIN_EDIT', 2);
      const ok = M.commitAutomaticCalculatorInventory({ inventory: M.useCalculatorStore.getState().inventory, movePreset: null, step: 'report' });
      assert.equal(ok, true, 'next change did not save');
      assert.equal(M.loadMyMovePlan()?.planOwner, id, 'next change: plan not given to ' + who);
      assert.equal(rows(M).join('|'), id + ':G_SOFA,GUEST_EDIT,AFTER_SIGNIN_EDIT', 'next change: saved row owner or guest edit wrong');
      assert.equal(storedSourceOwner(p.win), id, 'next change: list source not given to ' + who);
    } finally { p.dom.window.close(); }
  });
}

test('Control, reworded R14.3: guest edit kept after sign-in as A; Save with no further change saves it but leaves the plan guest', async () => {
  const p = await guestEdited();
  try {
    const M = p.M;
    M.handleMoveAuthIdentity(A);
    const saved = M.pushCalculatorInventoryIntoPlan({ inventory: M.useCalculatorStore.getState().inventory, movePreset: null, step: 'report' });
    assert.equal(saved, true, 'Save did not report saved');
    assert.equal(rows(M).join('|'), 'guest:G_SOFA,GUEST_EDIT', 'Save changed owner or lost edit: ' + rows(M).join('|'));
  } finally { p.dom.window.close(); }
});
