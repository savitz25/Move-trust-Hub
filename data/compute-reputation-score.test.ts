import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeAutoTransportReputationScore } from './seed-auto-transport';
import { computeReputationScore } from './seed-companies';
import type { Company } from '@/types';

const base: Partial<Company> = {
  overallRating: 4,
  reviewCount: 60,
  fmcsaComplaints: 0,
  fmcsaShipments: 1000,
  isVerified: true,
  yearsInBusiness: 14,
};

const ratings = ['NR', 'A+', 'A', 'B', 'F'] as const;

test('stored BBB ratings do not change computed reputation scores', () => {
  const scores = ratings.map((bbbRating) =>
    computeReputationScore({ ...base, bbbRating })
  );
  for (const score of scores) {
    assert.equal(score, scores[0]);
  }
});

test('stored BBB ratings do not change auto-transport reputation scores', () => {
  const scores = ratings.map((bbbRating) =>
    computeAutoTransportReputationScore({ ...base, bbbRating })
  );
  for (const score of scores) {
    assert.equal(score, scores[0]);
  }
});
