import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMoveIdentifiers } from './identifier';

test('a colon after USDOT, DOT, or MC is a typed identifier', () => {
  for (const [raw, type, value] of [
    ['MC: 120905', 'mc', '120905'],
    ['MC:120905', 'mc', '120905'],
    ['USDOT: 120905', 'usdot', '120905'],
    ['USDOT:120905', 'usdot', '120905'],
    ['DOT: 120905', 'usdot', '120905'],
    ['DOT:120905', 'usdot', '120905'],
  ] as const) {
    const parsed = parseMoveIdentifiers(raw);
    assert.equal(parsed.error, undefined, raw);
    assert.equal(parsed.identifiers.length, 1, raw);
    assert.equal(parsed.identifiers[0]?.type, type, raw);
    assert.equal(parsed.identifiers[0]?.value, value, raw);
    assert.equal(parsed.identifiers[0]?.rawSpan, raw, raw);
    assert.ok(parsed.identifiers[0]?.normalization.includes('Removed label separator'), raw);
  }
});

test('existing labelled forms and ambiguity checks stay unchanged', () => {
  for (const [raw, type, value] of [
    ['MC 120905', 'mc', '120905'],
    ['MC-120905', 'mc', '120905'],
    ['MC #120905', 'mc', '120905'],
    ['USDOT 120905', 'usdot', '120905'],
    ['DOT-120905', 'usdot', '120905'],
    ['USDOT 120 905', 'usdot', '120905'],
  ] as const) {
    const parsed = parseMoveIdentifiers(raw);
    assert.equal(parsed.error, undefined, raw);
    assert.equal(parsed.identifiers[0]?.type, type, raw);
    assert.equal(parsed.identifiers[0]?.value, value, raw);
  }

  assert.match(
    parseMoveIdentifiers('USDOT: 120905, 4').error ?? '',
    /ambiguous/
  );
  assert.match(
    parseMoveIdentifiers('USDOT 3244 and 649').error ?? '',
    /ambiguous/
  );
  assert.match(
    parseMoveIdentifiers('MC: 120905 MC: 87821').error ?? '',
    /same family/
  );
  assert.equal(parseMoveIdentifiers('USDOT 3244 MC: 649').identifiers[1]?.value, '649');
});
