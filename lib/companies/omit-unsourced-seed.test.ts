import assert from 'node:assert/strict';
import test from 'node:test';
import { seedCompanies } from '@/data/seed-companies';
import { shortlistRatingLabel } from '@/lib/home/shortlist-filters';
import { omitUnsourcedSeedFields } from './omit-unsourced-seed';

test('a removed catalog rating stays unavailable instead of looking like no reviews', () => {
  const allied = seedCompanies.find((company) => company.usdotNumber === '76235');
  assert.ok(allied);
  assert.ok(allied.overallRating > 0);
  assert.ok((allied.reviewCount ?? 0) > 0);
  const omitted = omitUnsourcedSeedFields({ ...allied });
  assert.equal(omitted.overallRating, 0);
  assert.equal(omitted.reviewCount, 0);
  assert.equal(omitted.ratingProvenance?.withheldReason, 'unsourced_seed');
  assert.equal(omitted.ratingProvenance?.applicable, false);
  assert.equal(shortlistRatingLabel(omitted), 'Rating not available');
});

test('a record that already shows zero reviews is not marked withheld', () => {
  const allied = seedCompanies.find((company) => company.usdotNumber === '76235');
  assert.ok(allied);
  const realZero = omitUnsourcedSeedFields({
    ...allied,
    overallRating: 0,
    reviewCount: 0,
    reputationScore: 0,
  });
  assert.equal(realZero.ratingProvenance, undefined);
  assert.equal(shortlistRatingLabel(realZero), 'Rating not available');
});
