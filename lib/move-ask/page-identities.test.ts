import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAskListRowVisible, pageAskIdentities } from '@/lib/move-ask/execute';

test('Ask overlap drops unpublished and held rows before the page slice and the total', () => {
  const rows = [
    { id: 'a', name: 'Alpha', publication_state: 'PUBLISHABLE', usdot_number: '111111' },
    { id: 'b', name: 'Bravo', publication_state: 'INGESTED', usdot_number: '222222' },
    { id: 'c', name: 'Held Stevens', publication_state: 'PUBLISHABLE', usdot_number: '72029' },
    { id: 'd', name: 'Delta', publication_state: null, usdot_number: '333333' },
    { id: 'e', name: 'Echo', publication_state: 'REVIEW_REQUIRED', usdot_number: '444444' },
    { id: 'f', name: 'Foxtrot', publication_state: 'INDEXABLE', usdot_number: '2861433' },
  ];
  const page = pageAskIdentities(rows.map((row) => row.id), rows, 1, 20);
  assert.deepEqual(page.rows.map((row) => row.id), ['a', 'd']);
  assert.equal(page.total, 2);
  assert.equal(isAskListRowVisible({ publication_state: null, usdot_number: '555555' }), true);
  assert.equal(isAskListRowVisible({ publication_state: 'PUBLISHABLE', usdot_number: '72029' }), false);
  assert.equal(isAskListRowVisible({ publication_state: 'INGESTED', usdot_number: '222222' }), false);
});

test('held and ingested rows on a later slice do not remain in the Ask total', () => {
  const rows = Array.from({ length: 25 }, (_, index) => ({
    id: `id-${String(index).padStart(2, '0')}`,
    name: `Mover ${String(index).padStart(2, '0')}`,
    publication_state: index >= 20 ? 'INGESTED' : index === 3 ? 'PUBLISHABLE' : null,
    usdot_number: index === 4 ? '173472' : String(200000 + index),
  }));
  const page = pageAskIdentities(rows.map((row) => row.id), rows, 1, 20);
  assert.equal(page.total, 19);
  assert.equal(page.rows.length, 19);
  assert.equal(page.rows.some((row) => row.usdot_number === '173472' || row.publication_state === 'INGESTED'), false);
  const second = pageAskIdentities(rows.map((row) => row.id), rows, 2, 20);
  assert.equal(second.total, 19);
  assert.equal(second.rows.length, 0);
});
