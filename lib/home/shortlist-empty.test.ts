import assert from 'node:assert/strict';
import test from 'node:test';
import { shortlistAreaState } from './shortlist-empty';

test('a restored plan never uses the empty-area message', () => {
  assert.equal(
    shortlistAreaState({ moverCount: 0, routeLoading: false, restored: true }),
    'restored'
  );
  assert.equal(
    shortlistAreaState({ moverCount: 0, routeLoading: false, restored: true, routeResolved: true }),
    'empty'
  );
  assert.equal(
    shortlistAreaState({ moverCount: 0, routeLoading: true, restored: true }),
    'loading'
  );
  assert.equal(
    shortlistAreaState({ moverCount: 3, routeLoading: false, restored: true }),
    'list'
  );
});

test('a fresh shortlist with no route can still be empty', () => {
  assert.equal(
    shortlistAreaState({ moverCount: 0, routeLoading: false, restored: false }),
    'empty'
  );
});
