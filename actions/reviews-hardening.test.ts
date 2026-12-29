import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('submitReview rate-limits before any moving_companies write', () => {
  const src = readFileSync('actions/reviews.ts', 'utf8');
  const start = src.indexOf('export async function submitReview');
  const end = src.indexOf('export async function submitReviewWithPhotos');
  assert.ok(start >= 0 && end > start);
  const fn = src.slice(start, end);

  const lookupAt = fn.indexOf('findMovingCompanyByCarrier');
  const rateAt = fn.indexOf('checkReviewRateLimit');
  const writeAt = fn.indexOf('findOrCreateMovingCompany');
  assert.ok(lookupAt >= 0, 'reads the existing carrier row');
  assert.ok(rateAt >= 0, 'runs the rate-limit check');
  assert.ok(writeAt >= 0, 'may create or update after the check');
  assert.ok(lookupAt < rateAt, 'lookup is a read before the rate-limit check');
  assert.ok(rateAt < writeAt, 'rate-limit runs before findOrCreateMovingCompany');
  assert.match(fn, /companyId:\s*existing\?\.id\s*\?\?\s*null/);
});
