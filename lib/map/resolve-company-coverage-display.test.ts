import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveCompanyCoverageDisplay } from '@/lib/map/resolve-company-coverage-display';

test('federal HHG Wave 1 coverage does not invent HQ or national service areas', () => {
  const result = resolveCompanyCoverageDisplay({
    coverage:
      'Interstate household-goods authority — confirm origin and destination with this company',
    headquarters: 'Boise, ID',
    assignmentStateSlugs: [],
  });
  assert.equal(result.isNational, false);
  assert.equal(result.coveredStateSlugs.size, 0);
  assert.match(result.description, /confirm origin and destination/i);
});

test('inactive USDOT coverage copy does not invent a national service area', () => {
  const result = resolveCompanyCoverageDisplay({
    coverage: 'USDOT registration inactive — confirm current operating authority with FMCSA',
    headquarters: 'Lutz, FL',
    assignmentStateSlugs: [],
  });
  assert.equal(result.isNational, false);
  assert.equal(result.coveredStateSlugs.size, 0);
  assert.match(result.description, /USDOT registration inactive/i);
  assert.doesNotMatch(result.description, /Interstate household-goods authority/i);
});

test('broker-only coverage display does not claim interstate household-goods carrier authority', () => {
  const result = resolveCompanyCoverageDisplay({
    coverage:
      'Interstate household-goods authority — confirm origin and destination with this company',
    headquarters: 'Miami, FL',
    entityType: 'Broker',
    role: 'Broker',
    interstateHhgAuthority: 'broker_record',
  });
  assert.equal(result.isNational, false);
  assert.equal(result.coveredStateSlugs.size, 0);
  assert.match(result.description, /Broker authority only/i);
  assert.doesNotMatch(result.description, /Interstate household-goods authority/i);
});
