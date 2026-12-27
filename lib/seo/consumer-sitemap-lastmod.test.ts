import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  CONSUMER_SITEMAP_LASTMOD,
  consumerSitemapLastModified,
} from './consumer-sitemap-lastmod';
import { STATEWIDE_ROUTES } from './statewide-routes';

const sitemapSource = readFileSync(join(process.cwd(), 'app/sitemap.ts'), 'utf8');

test('consumer sitemap lastmod is a content day, not generation time', () => {
  assert.equal(consumerSitemapLastModified(''), '2026-12-22');
  assert.equal(consumerSitemapLastModified('/moving-calculator'), '2026-12-23');
  assert.equal(consumerSitemapLastModified('/resources/scams'), '2026-12-26');
  assert.equal(consumerSitemapLastModified('/resources/interstate-moving-damage-claims'), '2026-07-26');
  assert.equal(consumerSitemapLastModified('/florida'), '2026-11-10');
  assert.equal(consumerSitemapLastModified('/new-jersey'), '2026-11-10');
  assert.equal(consumerSitemapLastModified('/hawaii'), '2026-10-14');
  assert.equal(consumerSitemapLastModified('/montana'), '2026-10-14');
  assert.equal(consumerSitemapLastModified('/washington'), '2026-12-21');
  assert.equal(consumerSitemapLastModified('/new-york'), '2026-12-21');
  assert.equal(consumerSitemapLastModified('/local-movers'), '2026-12-27');
  assert.equal(consumerSitemapLastModified('/tools/move-quote-check'), '2026-12-23');
  assert.equal(consumerSitemapLastModified('/tools/move-quote-check/compare'), '2026-12-23');
  assert.equal(consumerSitemapLastModified('/privacy-policy'), '2026-12-26');
  assert.equal(consumerSitemapLastModified('/moving-to/florida'), '2026-07-18');
  assert.equal(consumerSitemapLastModified('/moving-to/delaware'), '2026-10-12');
  assert.equal(consumerSitemapLastModified('/about/methodology'), '2026-12-22');
  assert.equal(consumerSitemapLastModified('/for-movers'), '2026-12-21');
  assert.equal(consumerSitemapLastModified('/not-a-published-route'), undefined);
  assert.doesNotMatch(sitemapSource, /lastModified:\s*new Date\(\)/);
  assert.doesNotMatch(sitemapSource, /UNCHANGED_CONSUMER_DAY|UNCHANGED_CLUSTER_DAY/);
  assert.match(sitemapSource, /if \(!lastModified\) return page/);
  assert.match(sitemapSource, /consumerSitemapLastModified/);
  assert.match(sitemapSource, /'\/about\/methodology'/);
  assert.match(sitemapSource, /'\/for-movers'/);
  assert.match(sitemapSource, /Quote Check results stay in the browser/);
  assert.match(sitemapSource, /indexableCoreRoutes/);
  assert.doesNotMatch(sitemapSource, /move-quote-check\/report/);
  assert.doesNotMatch(sitemapSource, /['"`]\/ask['"`]/);
  assert.doesNotMatch(sitemapSource, /['"`]\/my-move['"`]/);
});

test('every published state page has its own content day', () => {
  for (const route of STATEWIDE_ROUTES) {
    const day = consumerSitemapLastModified(route);
    assert.match(day ?? '', /^\d{4}-\d{2}-\d{2}$/, route);
    assert.notEqual(day, '2026-07-01', route);
    assert.notEqual(day, '2026-06-29', route);
  }
});
test('sitemap dates stay on the www host shape and skip noindex tools', () => {
  for (const [route, day] of Object.entries(CONSUMER_SITEMAP_LASTMOD)) {
    assert.match(day, /^\d{4}-\d{2}-\d{2}$/, route);
    assert.equal(route.includes('?'), false, route);
    assert.notEqual(route, '/ask');
    assert.notEqual(route, '/my-move');
    assert.notEqual(route, '/local-movers/sitemap');
  }
});
