import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module from 'node:module';
import { after, before, test } from 'node:test';
import { prepareCompaniesForDirectoryClient } from '@/lib/directory/directory-client-payload';
import { stripPublicReputationScore } from '@/lib/directory/public-company-payload';
import { companyToLocalMover } from '@/lib/local-movers/company-to-local-mover';
import { getMoversForCounty } from '@/lib/local-movers/index';
import { buildMoverSchemaNode } from '@/lib/local-movers/schema-helpers';
import { mapCompanyRow } from '@/lib/supabase/queries/companies';
import type { Company } from '@/types';

/** What /compare, /companies, the county pages and the company APIs must never send. */
const FORBIDDEN =
  /"googleData"|"googleSummary"|"publicScrapeData"|"ratingProvenance"|"overallRating"|"reviewCount"|"review_count"|"review_snippets"|"place_id"|"rating":\s*[\d"]|"bbb\w*"|"award":"BBB|SECRET_|"fmcsaRaw"|"fmcsa_raw"|"ein":/i;

const google = {
  source: 'google_places_api',
  status: 'ok',
  place_id: 'SECRET_PLACE',
  name: 'Harbor Gate Movers',
  rating: 3.4,
  review_count: 95,
  formatted_address: 'SECRET_ADDRESS 10 Dock Street, Savannah, GA 31401',
  phone: 'SECRET_PHONE',
  website_url: 'https://SECRET_SITE.example',
  review_snippets: [{ text: 'SECRET_REVIEW', author: 'A', rating: 5 }],
  last_fetched: '2026-07-15T12:00:00.000Z',
};
const row = {
  id: 'co-1',
  slug: 'harbor-gate-movers',
  name: 'Harbor Gate Movers',
  headquarters: 'Savannah, GA',
  usdot_number: '1002003',
  service_scope: 'interstate',
  publication_state: 'PUBLISHABLE',
  overall_rating: 3.4,
  review_count: 95,
  rating_breakdown: { fiveStar: 9 },
  bbb_rating: 'A+',
  bbb_accredited: true,
  bbb_business_id: 'SECRET_BBB',
  phone: 'SECRET_COLUMN_PHONE',
  website: 'https://SECRET_COLUMN.example',
  email: 'secret@SECRET_COLUMN.example',
  physical_address: 'SECRET_COLUMN_STREET',
  fmcsa_raw: {
    phyStreet: '400 River Road',
    phyCity: 'Savannah',
    phyState: 'GA',
    phyZipcode: '31401',
    telephone: '9125550199',
    ein: '12-3456789',
  },
  verification_sources: {
    google,
    public_scrape: {
      confidence: 'public',
      bbb_rating: 'A+',
      bbb_profile_url: 'https://www.bbb.org/SECRET_PROFILE',
      sources: { bbb: { status: 'ok', method: 'profile' } },
    },
  },
};
/** A company as an old cache entry could still hold it. */
const loaded = {
  ...mapCompanyRow(row),
  googleData: google,
  overallRating: 3.4,
  reviewCount: 95,
  bbbRating: 'A+',
  bbbAccredited: true,
  bbbBusinessId: 'SECRET_BBB',
  publicScrapeData: row.verification_sources.public_scrape,
  ein: '12-3456789',
} as unknown as Company;

const env = { ...process.env };
before(() => {
  process.env.MOVE_ENABLE_SEED_DATA = '1';
  for (const key of ['VERCEL', 'VERCEL_ENV', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY']) {
    delete process.env[key];
  }
});
after(() => {
  process.env = env;
});

test('a mapped list row holds no Google or BBB value and no place ID', () => {
  const mapped = mapCompanyRow(row);
  assert.equal(mapped.phone, '9125550199');
  assert.equal(mapped.website, '');
  assert.equal(mapped.email, null);
  assert.match(mapped.physicalAddress ?? '', /400 River Road/);
  assert.doesNotMatch(mapped.physicalAddress ?? '', /SECRET_COLUMN_STREET/);
  assert.doesNotMatch(JSON.stringify(mapped), /SECRET_|3\.4|95|A\+/);
});

test('/companies and /api/directory/companies send none of the keys', () => {
  const sent = JSON.stringify(prepareCompaniesForDirectoryClient([loaded]));
  assert.match(sent, /harbor-gate-movers/);
  assert.doesNotMatch(sent, FORBIDDEN);
});

test('/compare, /auto-transport and the compare and company APIs send none of the keys', () => {
  const sent = JSON.stringify(stripPublicReputationScore(loaded));
  assert.match(sent, /harbor-gate-movers/);
  assert.doesNotMatch(sent, FORBIDDEN);
  for (const file of [
    'app/(move)/compare/page.tsx',
    'app/(move)/auto-transport/page.tsx',
    'app/api/compare/companies/route.ts',
    'app/api/companies/route.ts',
  ]) {
    assert.match(readFileSync(file, 'utf8'), /(\(\s*stripPublicReputationScore\s*\)|stripPublicReputationScore\()/, file);
  }
});

test('GET /api/companies sends none of the keys', async () => {
  const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown };
  const original = loader._load;
  loader._load = function (request, ...rest) {
    if (request === '@/lib/data-server' || /lib[\\/]data-server(\.ts)?$/.test(request)) {
      return { getAllCompanies: async () => [loaded] };
    }
    return original.call(this, request, ...rest);
  };
  try {
    const { GET } = require('../../app/api/companies/route') as typeof import('@/app/api/companies/route');
    for (const fields of ['full', 'directory']) {
      const body = await (await GET(new Request(`http://localhost/api/companies?limit=50&fields=${fields}`))).text();
      assert.ok(JSON.parse(body).companies.length > 0, fields);
      assert.doesNotMatch(body, FORBIDDEN, fields);
    }
  } finally {
    loader._load = original;
  }
});

test('GET /api/compare/companies sends none of the keys', async () => {
  const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown };
  const original = loader._load;
  loader._load = function (request, ...rest) {
    if (request === '@/lib/data-server' || /lib[\\/]data-server(\.ts)?$/.test(request)) {
      return { getCompanyBySlugAsync: async () => loaded };
    }
    return original.call(this, request, ...rest);
  };
  try {
    const { GET } = require('../../app/api/compare/companies/route') as typeof import('@/app/api/compare/companies/route');
    const url = 'http://localhost/api/compare/companies?slugs=harbor-gate-movers';
    const body = await (await GET(new Request(url))).text();
    assert.equal(JSON.parse(body).companies.length, 1);
    assert.doesNotMatch(body, FORBIDDEN);
  } finally {
    loader._load = original;
  }
});

test('county movers and their structured data send none of the keys', () => {
  const movers = getMoversForCounty('texas', 'harris')!.movers;
  assert.ok(movers.length > 0);
  assert.doesNotMatch(JSON.stringify(movers), FORBIDDEN);
  assert.doesNotMatch(JSON.stringify(companyToLocalMover(row as never)), FORBIDDEN);
  const node = buildMoverSchemaNode(
    { ...movers[0]!, bbbRating: 'A+', rating: 4.9, reviewCount: 9 },
    'https://www.movetrusthub.com/local-movers/texas/harris',
    undefined,
    'Texas',
    'place',
    (_, url) => url
  );
  assert.doesNotMatch(JSON.stringify(node), /award|BBB|aggregateRating/i);
});

test('the shared evidence text and badge legend do not describe BBB grades or Google ratings', async () => {
  const { REPUTATION_SCORE_FACTORS, REPUTATION_SCORE_SUMMARY } = await import('@/lib/trust/reputation-score-factors');
  const { VERIFICATION_BADGE_LEGEND } = await import('@/lib/trust/site-messaging');
  const text = JSON.stringify([REPUTATION_SCORE_FACTORS, REPUTATION_SCORE_SUMMARY, VERIFICATION_BADGE_LEGEND]);
  assert.doesNotMatch(text, /BBB|Google/);
});
