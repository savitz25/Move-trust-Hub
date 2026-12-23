import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ensureActivePlanInSession } from './active-plan';
import { EMPTY_PLAN_STATE, type MyMovePlanState } from './types';

const place = (label: string, stateCode: string, stateSlug: string): MyMovePlanState['fromPlace'] =>
  ({
    kind: 'city',
    label,
    city: '',
    stateCode,
    stateSlug,
    zip: null,
    moversHref: '/',
    countySlug: null,
    countyName: null,
  }) as MyMovePlanState['fromPlace'];

function installStorage() {
  const local = new Map<string, string>();
  const session = new Map<string, string>();
  const listeners = new Map<string, Array<(event: Event) => void>>();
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
    configurable: true,
    value: {
      addEventListener: (type: string, fn: (event: Event) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      dispatchEvent: (event: Event) => {
        for (const fn of listeners.get(event.type) ?? []) fn(event);
        return true;
      },
    },
  });
  return { local, session };
}

test('a library record dated one day ahead saves once and keeps the full plan', () => {
  const { local, session } = installStorage();
  let saves = 0;
  const originalSet = sessionStorage.setItem.bind(sessionStorage);
  sessionStorage.setItem = (key: string, value: string) => {
    if (key === 'mth-my-move-plan-v1') saves += 1;
    originalSet(key, value);
  };
  window.addEventListener('mth-my-move-plan', () => {
    ensureActivePlanInSession();
  });

  const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const plan: MyMovePlanState = {
    ...EMPTY_PLAN_STATE,
    step: 'route',
    fromPlace: place('New Jersey', 'NJ', 'new-jersey'),
    toPlace: place('Florida', 'FL', 'florida'),
    shortlist: [{ name: 'Alpha Van', slug: 'alpha-van' } as MyMovePlanState['shortlist'][number]],
    inventory: [{ id: 'sofa', name: 'Sofa', volume: 35, quantity: 1 }],
    quoteChecks: [
      {
        id: 'qc-future',
        savedAt: future,
        estimateTypeLabel: 'Binding',
        summaryHeadline: 'Deposit needs a closer look',
        findingTitles: ['Large deposit'],
        toolPath: '/tools/move-quote-check',
      },
    ],
    updatedAt: future,
  };
  localStorage.setItem(
    'mth-my-move-plans-library-v1',
    JSON.stringify([
      {
        id: 'future-plan',
        name: 'New Jersey → Florida',
        createdAt: future,
        updatedAt: future,
        archived: false,
        plan,
        readiness: 0,
      },
    ])
  );
  localStorage.setItem('mth-my-move-plan-active-id', 'future-plan');

  const opened = ensureActivePlanInSession();
  assert.equal(saves, 1);
  assert.equal(opened?.fromPlace?.label, 'New Jersey');
  assert.equal(opened?.toPlace?.label, 'Florida');
  assert.equal(opened?.shortlist?.[0]?.slug, 'alpha-van');
  assert.equal(opened?.inventory?.[0]?.name, 'Sofa');
  assert.equal(opened?.quoteChecks?.[0]?.findingTitles[0], 'Large deposit');

  const library = JSON.parse(local.get('mth-my-move-plans-library-v1') || '[]');
  assert.equal(library.length, 1);
  assert.equal(library[0]?.id, 'future-plan');
  assert.equal(library[0]?.plan?.fromPlace?.label, 'New Jersey');
  assert.equal(library[0]?.plan?.toPlace?.label, 'Florida');
  assert.equal(library[0]?.plan?.shortlist?.[0]?.slug, 'alpha-van');
  assert.equal(library[0]?.plan?.inventory?.[0]?.name, 'Sofa');
  assert.equal(library[0]?.plan?.quoteChecks?.[0]?.findingTitles[0], 'Large deposit');
  assert.equal(local.get('mth-my-move-plan-active-id'), 'future-plan');
  assert.equal(session.has('mth-my-move-plan-v1'), true);
});
