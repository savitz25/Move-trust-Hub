import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isGooglePlacesPersistAllowed } from '@/lib/verification/third-party-content';

test('persistGoogleSnapshot and enrich-google-batch refuse writes without ALLOW_GOOGLE_PLACES_PERSIST', () => {
  const persist = readFileSync('lib/verification/persist-google-snapshot.ts', 'utf8');
  const batch = readFileSync('scripts/enrich-google-batch.ts', 'utf8');
  assert.match(persist, /isGooglePlacesPersistAllowed/);
  assert.match(persist, /ALLOW_GOOGLE_PLACES_PERSIST is not true/);
  assert.match(batch, /isGooglePlacesPersistAllowed/);
  assert.match(batch, /process\.exit\(1\)/);
  const previous = process.env.ALLOW_GOOGLE_PLACES_PERSIST;
  delete process.env.ALLOW_GOOGLE_PLACES_PERSIST;
  assert.equal(isGooglePlacesPersistAllowed(), false);
  if (previous === undefined) delete process.env.ALLOW_GOOGLE_PLACES_PERSIST;
  else process.env.ALLOW_GOOGLE_PLACES_PERSIST = previous;
});
