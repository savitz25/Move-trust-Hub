/**
 * MOVE-GOOGLE-SEO-RECOVERY-001 item 6: Index Desk /moving-to disposition.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { getPublishedCityHubSlugs } from '@/lib/destinations/content';
import { getClusterParentMarkets, getMarketBySlug, getMarketPath } from '@/lib/destinations/markets';
import { cityHubMetadataForSlug } from '@/lib/destinations/resolve-city-hub-page';
import { evaluateCityHubIndexability } from '@/lib/seo/city-indexability';
import { isIndexDeskNoindexCityHub } from '@/lib/seo/moving-to-index-desk';
import {
  MOVING_TO_INDEX_DESK_NOINDEX,
  MOVING_TO_INDEX_DESK_RETAIN,
  MOVING_TO_INDEX_DESK_SOURCE_SHA256,
} from '@/lib/seo/moving-to-index-desk-20261229';
import { cityIndexRollup } from '@/lib/seo/thin-pages-inventory';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

function publishedCityPaths(): Map<string, string> {
  const paths = new Map<string, string>();
  for (const slug of getPublishedCityHubSlugs()) {
    const market = getMarketBySlug(slug);
    if (!market || market.isClusterParent) continue;
    paths.set(getMarketPath(market), slug);
  }
  return paths;
}

test('Index Desk list is the supplied file: 94 retain, 386 noindex, no overlap or duplicates', () => {
  assert.equal(
    MOVING_TO_INDEX_DESK_SOURCE_SHA256,
    '65102ee3c1b9515d44dcf79d68860055ad5152a1c3e2591d001701bbf609091f'
  );
  assert.equal(MOVING_TO_INDEX_DESK_RETAIN.length, 94);
  assert.equal(MOVING_TO_INDEX_DESK_NOINDEX.length, 386);
  const all = [...MOVING_TO_INDEX_DESK_RETAIN, ...MOVING_TO_INDEX_DESK_NOINDEX];
  assert.equal(new Set(all).size, 480);
});

test('every listed URL is a published city page and every published city page is listed', () => {
  const published = publishedCityPaths();
  const listed = new Set([...MOVING_TO_INDEX_DESK_RETAIN, ...MOVING_TO_INDEX_DESK_NOINDEX]);
  assert.deepEqual([...listed].filter((path) => !published.has(path)), []);
  assert.deepEqual([...published.keys()].filter((path) => !listed.has(path)), []);
});

test('noindex URLs get noindex, follow metadata; retained URLs stay indexable', () => {
  const published = publishedCityPaths();
  for (const path of MOVING_TO_INDEX_DESK_NOINDEX) {
    const metadata = cityHubMetadataForSlug(published.get(path)!);
    assert.deepEqual(metadata.robots, { index: false, follow: true }, path);
  }
  for (const path of MOVING_TO_INDEX_DESK_RETAIN) {
    const slug = published.get(path)!;
    assert.equal(evaluateCityHubIndexability(getMarketBySlug(slug)!).tier, 'index', path);
    const robots = cityHubMetadataForSlug(slug).robots as { index?: boolean } | undefined;
    assert.notEqual(robots?.index, false, path);
  }
});

test('sitemap city set equals the 94 retained URLs', () => {
  const kept = cityIndexRollup().flatMap((row) => row.kept).sort();
  assert.deepEqual(kept, [...MOVING_TO_INDEX_DESK_RETAIN].sort());
  const sitemap = readFileSync(join(root, 'app/sitemap.ts'), 'utf8');
  assert.match(sitemap, /\.filter\(\(market\) => !isIndexDeskNoindexCityHub\(market\)\)/);
});

test('cluster landings are not listed and the gate never applies to them', () => {
  const listed = new Set([...MOVING_TO_INDEX_DESK_RETAIN, ...MOVING_TO_INDEX_DESK_NOINDEX]);
  for (const market of getClusterParentMarkets()) {
    assert.equal(listed.has(getMarketPath(market)), false, market.slug);
    assert.equal(isIndexDeskNoindexCityHub(market), false, market.slug);
  }
});

test('county indexing is untouched by item 6', () => {
  for (const file of ['app/sitemap-local/sitemap.ts', 'lib/local-movers/county-page-seo.ts']) {
    assert.doesNotMatch(readFileSync(join(root, file), 'utf8'), /moving-to-index-desk/, file);
  }
});
