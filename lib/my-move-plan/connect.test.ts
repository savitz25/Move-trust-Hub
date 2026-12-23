import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  incomingRouteConflicts,
  mergeInventoryIntoPlan,
  mergeQuoteCheckIntoPlan,
  nextMoveAction,
  normalizeQuoteChecks,
  workspaceProgress,
} from './connect';
import {
  attachQuoteCheckToActivePlan,
  detachActivePlanForNewRoute,
  ensureActivePlanInSession,
  saveActiveGuestPlan,
  saveInventoryOntoActivePlan,
} from './active-plan';
import { getActivePlanId, listLocalPlans } from './plan-library';
import { EMPTY_PLAN_STATE, type MyMovePlanState } from './types';

const place = (label: string, stateCode: string, stateSlug: string): MyMovePlanState['fromPlace'] =>
  ({
    kind: 'city',
    label,
    city: label.split(',')[0] ?? label,
    stateCode,
    stateSlug,
    zip: null,
    moversHref: '/',
    countySlug: null,
    countyName: null,
  }) as MyMovePlanState['fromPlace'];

const sofa = { id: 'sofa', name: 'Sofa', volume: 35, quantity: 1 };
const mover = (name: string) => ({ name, slug: name.toLowerCase() }) as MyMovePlanState['shortlist'][number];

function installStorage() {
  const local = new Map<string, string>();
  const session = new Map<string, string>();
  const make = (mem: Map<string, string>) => ({
    getItem: (key: string) => (mem.has(key) ? mem.get(key)! : null),
    setItem: (key: string, value: string) => {
      mem.set(key, value);
    },
    removeItem: (key: string) => {
      mem.delete(key);
    },
  });
  Object.defineProperty(globalThis, 'localStorage', { value: make(local), configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: make(session), configurable: true });
  Object.defineProperty(globalThis, 'window', {
    value: { dispatchEvent: () => true },
    configurable: true,
  });
}

test('calculator inventory creates a plan and a later save keeps the shortlist', () => {
  const created = mergeInventoryIntoPlan(null, [sofa], null);
  assert.equal(created.inventory.length, 1);
  assert.equal(created.step, 'route');
  const withMovers = {
    ...created,
    fromPlace: place('Florida', 'FL', 'florida'),
    toPlace: place('New Jersey', 'NJ', 'new-jersey'),
    shortlist: [mover('Alpha Van'), mover('Beta Van')],
    step: 'shortlist' as const,
  };
  const again = mergeInventoryIntoPlan(withMovers, [{ ...sofa, quantity: 2 }], null);
  assert.equal(again.shortlist.length, 2);
  assert.equal(again.fromPlace?.label, 'Florida');
  assert.equal(again.inventory[0]?.quantity, 2);
  assert.equal(again.step, 'shortlist');
});

test('quote check findings attach without raw estimate text', () => {
  const plan = mergeInventoryIntoPlan(null, [sofa], null);
  const next = mergeQuoteCheckIntoPlan(plan, {
    id: 'qc1',
    savedAt: '2026-12-23T00:00:00.000Z',
    estimateTypeLabel: 'Binding',
    summaryHeadline: 'Deposit needs a closer look',
    findingTitles: ['Large deposit', 'Payment by Zelle'],
    usdot: '614506',
    companyName: 'Example Van Lines',
    toolPath: '/tools/move-quote-check',
  });
  assert.equal(next.inventory.length, 1);
  assert.equal(next.quoteChecks?.length, 1);
  assert.deepEqual(next.quoteChecks?.[0]?.findingTitles, ['Large deposit', 'Payment by Zelle']);
  const packed = JSON.stringify(next);
  assert.equal(packed.includes('rawPaste'), false);
  assert.equal(packed.includes('zelle@example'), false);
  const dirty = normalizeQuoteChecks([
    {
      id: 'qc2',
      savedAt: '2026-12-23T00:00:00.000Z',
      findingTitles: ['Missing USDOT'],
      rawPaste: 'full estimate body that must not be stored',
      depositAmount: '9999',
    },
  ]);
  assert.equal(JSON.stringify(dirty).includes('full estimate body'), false);
  assert.equal(JSON.stringify(dirty).includes('9999'), false);
  assert.equal(dirty[0]?.findingTitles[0], 'Missing USDOT');
});

test('progress names the route, inventory, shortlist, and estimates', () => {
  const plan: MyMovePlanState = {
    ...EMPTY_PLAN_STATE,
    fromPlace: place('Miami, FL', 'FL', 'florida'),
    toPlace: place('Newark, NJ', 'NJ', 'new-jersey'),
    shortlist: [mover('Alpha Van'), mover('Beta Van')],
    inventory: [sofa],
    quoteChecks: [
      {
        id: 'qc1',
        savedAt: '2026-12-23T00:00:00.000Z',
        estimateTypeLabel: 'Binding',
        summaryHeadline: 'Flags',
        findingTitles: ['Large deposit'],
        toolPath: '/tools/move-quote-check',
      },
    ],
  };
  const progress = workspaceProgress(plan);
  assert.equal(progress.route, 'Miami, FL → Newark, NJ');
  assert.equal(progress.inventoryDone, true);
  assert.equal(progress.shortlistCount, 2);
  assert.equal(progress.estimatesChecked, 1);
  assert.equal(nextMoveAction(plan).id, 'review-findings');
  assert.equal(nextMoveAction({ ...plan, quoteChecks: [] }).id, 'quote-check');
  assert.equal(nextMoveAction({ ...plan, shortlist: [], quoteChecks: [] }).id, 'shortlist');
  assert.equal(nextMoveAction({ ...EMPTY_PLAN_STATE, inventory: [sofa] }).id, 'set-route');
  assert.equal(nextMoveAction(null).id, 'add-inventory');
});

test('a different route conflicts and the same route does not', () => {
  const saved: MyMovePlanState = {
    ...EMPTY_PLAN_STATE,
    fromPlace: place('Florida', 'FL', 'florida'),
    toPlace: place('New Jersey', 'NJ', 'new-jersey'),
    inventory: [sofa],
    shortlist: [mover('Alpha Van')],
  };
  assert.equal(incomingRouteConflicts(null, 'Texas', 'California'), false);
  assert.equal(incomingRouteConflicts(EMPTY_PLAN_STATE, 'Florida', 'New Jersey'), false);
  assert.equal(incomingRouteConflicts(saved, 'Florida', 'New Jersey'), false);
  assert.equal(incomingRouteConflicts(saved, 'Texas', 'California'), true);
  assert.equal(incomingRouteConflicts({ ...EMPTY_PLAN_STATE, inventory: [sofa] }, 'Texas', 'California'), true);
  assert.equal(incomingRouteConflicts(saved, '', ''), false);
});

test('device plan keeps inventory, shortlist, and findings across saves', () => {
  installStorage();
  const created = saveInventoryOntoActivePlan([sofa], null);
  assert.equal(created.inventory[0]?.name, 'Sofa');
  const withRoute = saveInventoryOntoActivePlan([sofa], null);
  assert.equal(withRoute.inventory.length, 1);
  saveActiveGuestPlan({
    ...ensureActivePlanInSession()!,
    fromPlace: place('Florida', 'FL', 'florida'),
    toPlace: place('New Jersey', 'NJ', 'new-jersey'),
    shortlist: [mover('Alpha Van'), mover('Beta Van')],
    step: 'shortlist',
  });
  attachQuoteCheckToActivePlan({
    id: 'qc-live',
    savedAt: '2026-12-23T12:00:00.000Z',
    estimateTypeLabel: 'Non-binding',
    summaryHeadline: 'Deposit flag',
    findingTitles: ['40% deposit'],
    toolPath: '/tools/move-quote-check',
  });
  detachActivePlanForNewRoute();
  const detached = ensureActivePlanInSession();
  assert.equal(detached, null);
  assert.equal(getActivePlanId(), null);
  const kept = listLocalPlans();
  assert.equal(kept.length, 1);
  assert.equal(kept[0]?.plan.inventory[0]?.name, 'Sofa');
  assert.equal(kept[0]?.plan.shortlist.length, 2);
  assert.equal(kept[0]?.plan.quoteChecks?.[0]?.findingTitles[0], '40% deposit');
  assert.equal(JSON.stringify(kept).includes('rawPaste'), false);
});
