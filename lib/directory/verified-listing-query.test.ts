import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
delete process.env.DATABASE_URL;

/** Serve one confirmed row and record every request the listing makes. */
async function requestsFor(filters: Record<string, unknown>) {
  const { queryDbDirectoryPage } = await import('@/lib/directory/query-db-directory-page');
  const urls: URL[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    urls.push(url);
    const row = {
      id: 'row-1', slug: 'row-movers', name: 'Row Movers', headquarters: 'Miami, FL', coverage: 'Continental US',
      usdot_number: '3999991', authority_active: true, fmcsa_last_checked: '2026-12-01T00:00:00Z', out_of_service: false, publication_state: 'PUBLISHABLE',
    };
    return new Response(JSON.stringify([row]), {
      status: 200,
      headers: { 'content-type': 'application/json', 'content-range': '0-0/1' },
    });
  }) as typeof fetch;
  try {
    const page = await queryDbDirectoryPage({ offset: 0, limit: 20, filters });
    return { urls, page };
  } finally {
    globalThis.fetch = original;
  }
}

test('a verified listing requires the stored authority flag in the database query', async () => {
  for (const filters of [
    { onlyVerified: true },
    { onlyVerified: true, services: ['Carrier'] },
    { onlyVerified: true, state: 'FL' },
    { onlyVerified: true, recordedHqState: 'FL' },
  ]) {
    const { urls, page } = await requestsFor(filters);
    const label = JSON.stringify(filters);
    assert.equal(urls.some((url) => url.pathname.includes('/rpc/')), false, label);
    assert.equal(urls[0]!.searchParams.get('authority_active'), 'eq.true', label);
    assert.ok(urls[0]!.searchParams.getAll('or').includes('(out_of_service.is.null,out_of_service.eq.false)'), label);
    assert.ok(
      urls[0]!.searchParams.getAll('or').some((value) => value.includes('fmcsa_raw->>statusCode.not.in.(I,INACTIVE)')),
      label
    );
    assert.ok(
      urls[0]!.searchParams.getAll('or').includes('(fmcsa_last_checked.not.is.null,fmcsa_raw.not.is.null)'),
      label
    );
    assert.ok(urls[0]!.searchParams.getAll('usdot_number').includes('not.is.null'), label);
    assert.equal(page.companies.length, 1, label);
    assert.equal(page.total, 1, label);
    assert.equal(page.hasMore, false, label);
  }
});

test('role and state stay in the database query, so totals and pages are exact', async () => {
  const carrier = await requestsFor({ onlyVerified: true, services: ['Carrier'] });
  assert.equal(carrier.urls[0]!.searchParams.get('entity_type'), 'in.(CARRIER,Carrier,carrier)');
  const florida = await requestsFor({ onlyVerified: true, state: 'FL' });
  const state = florida.urls[0]!.searchParams.getAll('or').find((value) => value.includes('headquarters'));
  assert.ok(state);
  assert.match(state, /headquarters\.ilike\."\* FL\*"/);
  assert.ok(state.includes('coverage_counties.cs."[{\\"stateSlug\\":\\"florida\\"}]"'));
});
