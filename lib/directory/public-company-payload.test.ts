import assert from 'node:assert/strict';
import test from 'node:test';
import {
  comparePublicCompaniesByName,
  stripPublicReputationScore,
} from './public-company-payload';

test('public company order is name, then id, and ignores the stored score', () => {
  const zebra = { id: 'z', slug: 'zebra', name: 'Zebra Movers', reputationScore: 99 };
  const alpha = { id: 'a', slug: 'alpha', name: 'alpha movers', reputationScore: 1 };
  const alphaLater = { id: 'b', slug: 'alpha-b', name: 'Alpha Movers', reputationScore: 50 };

  const ordered = [zebra, alphaLater, alpha].sort(comparePublicCompaniesByName);
  assert.deepEqual(
    ordered.map((company) => company.id),
    ['a', 'b', 'z']
  );
});

test('public payload keeps the field and replaces a real score with zero', () => {
  const source = { id: 'a', name: 'Alpha', reputationScore: 87 };
  const stripped = stripPublicReputationScore(source);
  assert.equal(stripped.reputationScore, 0);
  assert.equal(source.reputationScore, 87);
  const zero = { reputationScore: 0 };
  assert.deepEqual(stripPublicReputationScore(zero), zero);
});
