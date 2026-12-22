import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildWelcomeBackSummary,
  completedMoveSteps,
  pickWelcomeBackPlan,
  planHasSavedData,
  welcomeBackRouteText,
} from './welcome-back';
import { EMPTY_PLAN_STATE, type MyMovePlanState } from '@/lib/my-move-plan/types';

const place = (label: string, city: string) =>
  ({
    kind: 'city',
    label,
    city,
    stateCode: 'TX',
    stateSlug: 'texas',
    zip: null,
    moversHref: '/',
    countySlug: null,
  }) as unknown as MyMovePlanState['fromPlace'];

const plan = (over: Partial<MyMovePlanState>): MyMovePlanState => ({ ...EMPTY_PLAN_STATE, ...over });

test('first-time visitors get no bar', () => {
  assert.equal(planHasSavedData(null), false);
  assert.equal(planHasSavedData(EMPTY_PLAN_STATE), false);
  assert.equal(buildWelcomeBackSummary(EMPTY_PLAN_STATE), null);
  assert.equal(
    pickWelcomeBackPlan({ sessionPlan: null, activePlanId: null, savedPlans: [] }),
    null
  );
  // Zero-volume inventory is not saved data.
  assert.equal(planHasSavedData(plan({ inventory: [{ id: 'a', name: 'Box', volume: 0, quantity: 3 }] })), false);
});

test('route and steps read from the saved plan', () => {
  const saved = plan({
    fromPlace: place('Austin, TX', 'Austin'),
    toPlace: place('Denver, CO', 'Denver'),
    shortlist: [{ name: 'A' } as never],
    inventory: [{ id: 'a', name: 'Sofa', volume: 35, quantity: 1 }],
    step: 'inventory',
  });
  const summary = buildWelcomeBackSummary(saved);
  assert.ok(summary);
  assert.equal(welcomeBackRouteText(summary), 'Your Austin → Denver move');
  assert.equal(summary.completedSteps, 3);
  assert.equal(summary.totalSteps, 4);
  assert.equal(completedMoveSteps({ ...saved, step: 'report' }), 4);
});

test('partial routes read naturally', () => {
  assert.equal(
    welcomeBackRouteText(buildWelcomeBackSummary(plan({ fromPlace: place('Austin, TX', '') }))!),
    'Your move from Austin'
  );
  assert.equal(
    welcomeBackRouteText(
      buildWelcomeBackSummary(plan({ inventory: [{ id: 'a', name: 'Sofa', volume: 35, quantity: 2 }] }))!
    ),
    'Your saved move'
  );
});

test('session plan wins, then the active plan, then the newest plan', () => {
  const a = plan({ fromPlace: place('Austin, TX', 'Austin') });
  const b = plan({ fromPlace: place('Boston, MA', 'Boston') });
  const c = plan({ fromPlace: place('Chicago, IL', 'Chicago') });
  const savedPlans = [
    { id: 'b', plan: b, updatedAt: '2026-12-01T00:00:00Z' },
    { id: 'c', plan: c, updatedAt: '2026-12-20T00:00:00Z' },
    { id: 'empty', plan: EMPTY_PLAN_STATE, updatedAt: '2026-12-21T00:00:00Z' },
  ];
  assert.equal(pickWelcomeBackPlan({ sessionPlan: a, activePlanId: 'b', savedPlans }), a);
  assert.equal(pickWelcomeBackPlan({ sessionPlan: EMPTY_PLAN_STATE, activePlanId: 'b', savedPlans }), b);
  assert.equal(pickWelcomeBackPlan({ sessionPlan: null, activePlanId: 'gone', savedPlans }), c);
});
