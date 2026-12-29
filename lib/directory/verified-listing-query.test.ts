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

// 001E: the verified filter is withheld at the database boundary. PostgREST cannot compare the
// stored FMCSA record's USDOT with the row's, so a verified page and count would include rows the
// evidence contract does not confirm (lib/fmcsa/interstate-authority.ts).
test('the verified flag is ignored: the query is the unfiltered one', async () => {
  for (const extra of [{}, { services: ['Carrier'] }, { state: 'FL' }, { recordedHqState: 'FL' }]) {
    const verified = await requestsFor({ ...extra, onlyVerified: true });
    const plain = await requestsFor(extra);
    const label = JSON.stringify(extra);
    assert.deepEqual(
      verified.urls.map((url) => url.pathname + url.search),
      plain.urls.map((url) => url.pathname + url.search),
      label
    );
    for (const url of verified.urls) {
      assert.equal(url.searchParams.get('authority_active'), null, label);
    }
  }
});

test('a stored flag and a check date do not make a listed row confirmed', async () => {
  const { page } = await requestsFor({ recordedHqState: 'FL' });
  for (const company of page.companies) {
    assert.notEqual(company.authorityActive, true, company.slug);
  }
});

test('old ?verified=true links parse to the unfiltered directory', async () => {
  const { directoryFiltersFromSearchParams } = await import('@/lib/directory/build-directory-api-query');
  assert.equal(directoryFiltersFromSearchParams({ verified: 'true' }).onlyVerified, false);
  assert.equal(directoryFiltersFromSearchParams({ verified: '1' }).onlyVerified, false);
});

test('the directory client offers no verified-only control', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync('components/directory/directory-client.tsx', 'utf8');
  assert.doesNotMatch(source, /Show only verified listings/);
  assert.doesNotMatch(source, /searchParams\.get\('verified'\)/);
});
