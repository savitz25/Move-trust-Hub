import assert from 'node:assert/strict';
import test from 'node:test';
import { CANONICAL_SUPABASE_URL } from '@/lib/supabase/canonical-project';
import { executeMoveRequest } from '@/lib/move-ask/execute';
import { fixtureFetch, publishedIdentity } from '@/lib/move-ask/r1-fixtures';

const avl = {
  ...publishedIdentity,
  id: 'american-van-lines',
  slug: 'american-van-lines',
  name: 'American Van Lines',
  fmcsa_legal_name: 'AMERICAN VAN LINES INC',
  usdot_number: '614506',
  mc_number: '295026',
};
const gentle = {
  ...publishedIdentity,
  id: 'gentle-giant',
  slug: 'gentle-giant-moving',
  name: 'Gentle Giant Moving Company',
  fmcsa_legal_name: 'GENTLE GIANT INTERSTATE COMPANY LLC',
  usdot_number: '373544',
  mc_number: 'MC-228137',
};
const baker = {
  ...publishedIdentity,
  id: 'baker-boy',
  slug: 'baker-boy-inc',
  name: 'Baker Boy Inc',
  fmcsa_legal_name: 'BAKER BOY INC',
  usdot_number: '2419686',
  mc_number: '295026',
};

async function withRows(run: () => Promise<void>) {
  const previous = {
    fetch: globalThis.fetch,
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    key: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  const fixture = fixtureFetch([avl, gentle, baker]);
  process.env.NEXT_PUBLIC_SUPABASE_URL = CANONICAL_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-only';
  globalThis.fetch = fixture.fetcher;
  try {
    await run();
  } finally {
    globalThis.fetch = previous.fetch;
    if (previous.url) process.env.NEXT_PUBLIC_SUPABASE_URL = previous.url;
    else delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (previous.key) process.env.SUPABASE_SERVICE_ROLE_KEY = previous.key;
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
}

test('MC search uses the reviewed SAFER number and does not keep the rejected stored number', async () => {
  await withRows(async () => {
    const american = await executeMoveRequest({ q: 'MC 294798' });
    assert.equal(american.terminalState, 'FOUND');
    assert.equal(american.results[0]?.displayName, 'American Van Lines');
    assert.equal(american.results[0]?.mc, '294798');
    assert.equal(american.results.some((row) => row.displayName === 'Baker Boy Inc'), false);

    const wrongAmerican = await executeMoveRequest({ q: 'MC 295026' });
    assert.equal(wrongAmerican.results.some((row) => row.entityId === 'american-van-lines'), false);
    assert.equal(wrongAmerican.results[0]?.entityId, 'baker-boy');
    assert.equal(wrongAmerican.results[0]?.mc, '295026');

    const giant = await executeMoveRequest({ q: 'MC 218762' });
    assert.equal(giant.terminalState, 'FOUND');
    assert.equal(giant.results[0]?.entityId, 'gentle-giant');
    assert.equal(giant.results[0]?.href, '/companies/gentle-giant-moving');
    assert.equal(giant.results[0]?.mc, '218762');

    const wrongGiant = await executeMoveRequest({ q: 'MC 228137' });
    assert.equal(wrongGiant.terminalState, 'NO_MATCH');
  });
});
