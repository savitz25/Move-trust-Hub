import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  const directoryOptions = between(directory, 'const SORT_OPTIONS', 'const BBB_OPTIONS');
  const autoOptions = between(auto, 'const SORT_OPTIONS', 'const COVERAGE_OPTIONS');

  for (const options of [directoryOptions, autoOptions]) {
    assert.match(options, /value: 'name', label: 'Name \(A → Z\)'/);
    assert.doesNotMatch(options, /reputation/i);
    assert.doesNotMatch(options, /Reputation Score/);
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
  assert.match(filters, /const mode = !sort \|\| sort === 'reputation' \? 'name' : sort;/);
  assert.match(query, /!filters\.sort \|\| filters\.sort === 'reputation' \? 'name' : filters\.sort/);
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
