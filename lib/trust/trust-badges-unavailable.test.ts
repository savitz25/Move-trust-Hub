import assert from 'node:assert/strict';
import { it } from 'node:test';
import { buildTrustBadges } from './trust-data';

it('without live figures the counted badges are left out, never filled with sample numbers', () => {
  const ids = buildTrustBadges(null).map((badge) => badge.id);
  assert.deepEqual(ids, ['fmcsa', 'vetting', 'methodology']);
  const labels = buildTrustBadges(null).map((badge) => badge.label).join(' ');
  assert.equal(/\d/.test(labels), false);
});

it('with live figures every badge is shown', () => {
  const badges = buildTrustBadges({ verifiedMovers: 4867, attributableReviews: 0, averageRating: 0, fmcsaLicensed: 4867 });
  assert.equal(badges.length, 5);
  assert.equal(badges[1]!.label, '4,867 Directory Movers');
});
