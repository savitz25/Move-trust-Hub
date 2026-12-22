import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getCounty } from '@/lib/local-movers/geography';
import { classifyMoverLocality } from '@/lib/local-movers/locality-rules';
import { localRelevanceScore } from '@/lib/local-movers/rank-county-movers';
import { segmentCountyMovers } from '@/lib/local-movers/segment-county-movers';
import type { LocalMover } from '@/lib/local-movers/types';

function mover(partial: Pick<LocalMover, 'id' | 'name' | 'city'> & Partial<LocalMover>): LocalMover {
  return {
    rating: 0,
    reviewCount: 0,
    shortDescription: '',
    services: ['Full Service'],
    headquartersState: 'FL',
    ...partial,
  };
}

test('Broward geographic groups stay intact and each group is alphabetical', () => {
  const county = getCounty('florida', 'broward');
  assert.ok(county);

  const laterNameHigherRelevance = mover({
    id: 'zebra',
    name: 'Zebra Local Movers',
    city: 'Fort Lauderdale',
    isLocalOnly: true,
    rating: 4.9,
    reviewCount: 400,
    listingSource: 'directory',
  });
  const earlierNameLowerRelevance = mover({
    id: 'alpha',
    name: 'Alpha Local Movers',
    city: 'Hollywood',
    isLocalOnly: true,
    rating: 1,
    reviewCount: 2,
  });
  const regional = mover({
    id: 'middle',
    name: 'Middle Regional Movers',
    city: 'Tampa',
    headquartersState: 'FL',
    rating: 5,
    reviewCount: 900,
  });
  const outOfState = mover({
    id: 'national',
    name: 'National Out Of State',
    city: 'Dallas',
    headquartersState: 'TX',
    rating: 5,
    reviewCount: 900,
  });

  assert.equal(classifyMoverLocality(laterNameHigherRelevance, county).class, 'local');
  assert.equal(classifyMoverLocality(earlierNameLowerRelevance, county).class, 'local');
  assert.notEqual(classifyMoverLocality(regional, county).class, 'local');
  assert.equal(classifyMoverLocality(outOfState, county).class, 'national');
  assert.ok(
    localRelevanceScore(laterNameHigherRelevance, county) >
      localRelevanceScore(earlierNameLowerRelevance, county)
  );

  const segments = segmentCountyMovers(
    [laterNameHigherRelevance, regional, earlierNameLowerRelevance, outOfState],
    county
  );

  assert.deepEqual(
    segments.localInState.map((row) => row.id),
    ['alpha', 'zebra']
  );
  assert.deepEqual(
    segments.national.map((row) => row.id),
    ['middle', 'national']
  );
  assert.deepEqual(
    segments.ordered.map((row) => row.id),
    ['alpha', 'zebra', 'middle', 'national']
  );
  assert.equal(segments.localInState[1]?.rating, 4.9);
  assert.equal(segments.localInState[1]?.reviewCount, 400);
});
