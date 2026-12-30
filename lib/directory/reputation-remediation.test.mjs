import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

function read(rel) {
  return readFileSync(join(root, rel), 'utf8');
}

function between(src, start, end) {
  const from = src.indexOf(start);
  assert.notEqual(from, -1, start);
  const to = src.indexOf(end, from + start.length);
  assert.notEqual(to, -1, end);
  return src.slice(from, to);
}

const CONSUMER_SURFACES = [
  'app/(move)/companies/page.tsx',
  'app/(move)/(marketing)/about/page.tsx',
  'app/(move)/(marketing)/about/methodology/page.tsx',
  'components/directory/directory-client.tsx',
  'components/directory/auto-transport-directory-client.tsx',
  'components/trust/how-we-score-panel.tsx',
  'components/trust/how-we-score-accordion.tsx',
  'lib/trust/reputation-score-factors.ts',
];

const BANNED = [
  /Browse all movers by reputation score/i,
  /How reputation scores and vetting work/i,
  /boosting scores/i,
  /advertising partner/i,
  /score weights?/i,
  /editorial composite/i,
  /Reputation Score \(High/i,
];

test('directory sort options are name order and do not offer a proprietary score', () => {
  const directory = read('components/directory/directory-client.tsx');
  const auto = read('components/directory/auto-transport-directory-client.tsx');
  const directoryOptions = between(directory, 'const SORT_OPTIONS', 'const isRetiredSort');
  const autoOptions = between(auto, 'const SORT_OPTIONS', 'const COVERAGE_OPTIONS');

  for (const options of [directoryOptions, autoOptions]) {
    assert.match(options, /value: 'name', label: 'Name \(A → Z\)'/);
    assert.doesNotMatch(options, /reputation|'rating'|'reviews'|BBB/i);
    assert.doesNotMatch(options, /Reputation Score/);
    assert.doesNotMatch(options, /value: 'complaints'|label: '[^']*complaint/i);
  }

  assert.match(
    directory,
    /if \(!requested \|\| requested === 'reputation'\) \{\s*return initialSearch\.trim\(\) \? 'relevance' : 'name';/
  );
  assert.match(auto, /if \(!requested \|\| requested === 'reputation'\) return 'name';/);
});

test('legacy score parameters fall back before they reach the directory query', () => {
  const filters = read('lib/directory/filter-companies.ts');
  const query = read('lib/directory/query-db-directory-page.ts');
  const api = read('lib/directory/build-directory-api-query.ts');
  assert.match(
    filters,
    /return !sort \|\| sort === 'reputation' \|\| sort === 'complaints' \? 'name' : sort;/
  );
  assert.match(filters, /const mode = effectiveDirectorySort\(sort\);/);
  // Every remaining filters.sort is the argument of effectiveDirectorySort.
  // A bare occurrence count is not the safeguard: an unguarded filters.sort fails this.
  const sortUses = query.match(/filters\.sort/g) ?? [];
  const guardedSorts = query.match(/effectiveDirectorySort\(filters\.sort\)/g) ?? [];
  assert.ok(sortUses.length >= 1);
  assert.equal(sortUses.length, guardedSorts.length);
  assert.doesNotMatch(query, /\.order\(\s*['"]reputation_score['"]/);
  assert.doesNotMatch(query, /ORDER BY[^\n]*reputation_score/i);
  assert.match(api, /if \(filters\.sort && filters\.sort !== 'reputation'\) params\.set\('sort', filters\.sort\);/);
});

test('default public listing SQL orders by name and does not read reputation_score', () => {
  const listing = read('lib/directory/listing-rank.ts');
  const sql = between(listing, 'export const PLAIN_REPUTATION_LISTING_SQL', 'export type PlainListingProbe');
  assert.match(sql, /ORDER BY v\.name_key ASC, v\.id ASC/);
  assert.doesNotMatch(sql, /reputation_score/);
});

test('consumer directory and methodology copy does not teach a proprietary score', () => {
  for (const rel of CONSUMER_SURFACES) {
    const src = read(rel);
    for (const banned of BANNED) {
      assert.doesNotMatch(src, banned, `${rel} matches ${banned}`);
    }
  }

  const factors = read('lib/trust/reputation-score-factors.ts');
  assert.match(factors, /We do not calculate a TrustHub score, grade, or "safer choice" ranking/);
  assert.match(read('components/trust/how-we-score-panel.tsx'), /Mover research evidence/);
  assert.match(
    read('app/(move)/companies/page.tsx'),
    /Default order is name\./
  );
  assert.match(
    read('app/(move)/(marketing)/resources/fmcsa/page.tsx'),
    /We do not calculate a Reputation Score or a safer-choice rank\./
  );
});

test('county geographic groups are name order and do not use a relevance score', () => {
  const segment = read('lib/local-movers/segment-county-movers.ts');
  const sortSeg = between(segment, 'const sortSeg', 'const localSorted');
  assert.match(sortSeg, /compareCountyMoversByName/);
  assert.doesNotMatch(sortSeg, /localRelevanceScore/);
  assert.doesNotMatch(sortSeg, /reputation/i);
  assert.doesNotMatch(sortSeg, /\.rating/);

  const rank = read('lib/local-movers/rank-county-movers.ts');
  const rankFn = between(rank, 'export function rankCountyMovers', 'export function nextRevealCount');
  assert.match(rankFn, /isTrueLocalMover/);
  assert.match(rankFn, /compareCountyMoversByName/);
  assert.doesNotMatch(rankFn, /localRelevanceScore/);
  assert.doesNotMatch(rankFn, /moverQualityScore/);
});

test('public company payloads sort by name and do not emit a real reputation score', () => {
  const companiesApi = read('app/api/companies/route.ts');
  assert.match(companiesApi, /comparePublicCompaniesByName/);
  assert.match(companiesApi, /stripPublicReputationScore/);
  assert.match(companiesApi, /fields === 'directory' \? prepareCompaniesForDirectoryClient\(page\) : page/);

  const helper = read('lib/directory/public-company-payload.ts');
  assert.match(helper, /localeCompare\(b\.name \|\| '', 'en', \{ sensitivity: 'base' \}\)/);
  assert.match(helper, /reputationScore = 0/);
  assert.match(helper, /PUBLIC_COMPANY_KEYS/);
  const allowlist = helper.slice(
    helper.indexOf('export const PUBLIC_COMPANY_KEYS'),
    helper.indexOf('] as const')
  );
  assert.doesNotMatch(allowlist, /fmcsaRaw/);
  assert.doesNotMatch(allowlist, /\bein\b/);

  assert.match(read('app/api/compare/companies/route.ts'), /stripPublicReputationScore/);
  assert.match(read('app/(move)/compare/page.tsx'), /stripPublicReputationScore/);
  assert.match(read('app/(move)/auto-transport/page.tsx'), /stripPublicReputationScore/);

  const health = read('app/api/directory/enrichment-health/route.ts');
  const authAt = health.indexOf('if (!(await isAdminSession()))');
  assert.notEqual(authAt, -1);
  assert.match(health, /status: 401/);
  assert.ok(authAt < health.indexOf('getCompanyBySlugAsync(slug)'), 'auth runs before company lookup');

  const localHealth = read('app/api/health/local-movers/route.ts');
  const localAuthAt = localHealth.indexOf('if (!(await isAdminSession()))');
  assert.notEqual(localAuthAt, -1);
  assert.match(localHealth, /status: 401/);
  assert.ok(
    localAuthAt < localHealth.indexOf('await getMoversForCountyAsync'),
    'local-movers health auth runs before county lookup'
  );
  assert.doesNotMatch(localHealth, /projectRef:/);
  assert.doesNotMatch(localHealth, /canonicalRef:/);
  assert.doesNotMatch(localHealth, /forbiddenRef:/);

  const companyType = read('types/index.ts');
  assert.match(companyType, /reputationScore: number/);
  assert.match(read('store/compare-store.ts'), /reputationScore/);
});

test('county pages do not claim a rank, a curated rankings badge, or descending item order', () => {
  const page = read('app/(move)/(marketing)/local-movers/[stateSlug]/[countySlug]/page.tsx');
  assert.doesNotMatch(page, /How we rank local movers/);
  assert.doesNotMatch(page, /Then ratings, review volume/);
  assert.doesNotMatch(page, /top 10 first/);
  assert.match(page, /Names inside each group are alphabetical/);

  const badge = read('components/local-movers/county-editorial-trust.tsx');
  assert.doesNotMatch(badge, /rankings/i);
  assert.doesNotMatch(badge, /Curated/);

  const schema = read('lib/local-movers/build-county-schema-graph.ts');
  assert.doesNotMatch(schema, /ItemListOrderDescending/);
  assert.doesNotMatch(schema, /itemListOrder/);
});

test('leftover consumer wording does not claim a reputation rank or a trusted-mover title', () => {
  assert.doesNotMatch(read('app/(move)/(marketing)/about/page.tsx'), /by reputation/i);
  assert.doesNotMatch(read('app/(move)/(marketing)/about/methodology/page.tsx'), /Editorial ratings combine/);
  assert.doesNotMatch(read('app/(move)/(marketing)/about/editorial-team/page.tsx'), /Ranking position/);
  assert.doesNotMatch(read('lib/local-movers/seo-metadata.ts'), /Trusted Movers/);
  assert.doesNotMatch(read('app/(move)/(marketing)/local-movers/page.tsx'), /Trusted Movers/);
  assert.doesNotMatch(read('lib/seo/destination-seo.ts'), /Trusted Movers/);
  assert.doesNotMatch(read('app/(move)/(marketing)/moving-to/page.tsx'), /Trusted Movers/);
  assert.doesNotMatch(read('lib/destinations/content/miami-fl.ts'), /vetted/i);
  assert.doesNotMatch(read('scripts/generate-hawaii-destination-content.mjs'), /Trusted Movers/);

  const contentDir = join(root, 'lib/destinations/content');
  for (const name of readdirSync(contentDir)) {
    if (!name.endsWith('.ts')) continue;
    assert.doesNotMatch(readFileSync(join(contentDir, name), 'utf8'), /Trusted Movers/, name);
  }
});

test('legacy methodology URLs point at the canonical methodology page', () => {
  const middleware = read('middleware.ts');
  assert.match(middleware, /pathname === '\/about\/how-we-score-movers'/);
  assert.match(middleware, /pathname === '\/about\/how-we-score-movers\/'/);
  assert.match(middleware, /dest\.pathname = '\/about\/methodology'/);
  assert.match(middleware, /NextResponse\.redirect\(dest, 301\)/);

  const config = read('next.config.ts');
  for (const source of [
    '/methodology',
    '/about/trust-center',
    '/about/trust',
    '/resources/how-we-score-movers',
  ]) {
    assert.match(config, new RegExp(`source: '${source.replaceAll('/', '\\/')}'`));
  }
  assert.match(config, /destination: '\/about\/methodology'/);
  assert.match(read('lib/trust/methodology-paths.ts'), /METHODOLOGY_PAGE_PATH = '\/about\/methodology'/);
});
