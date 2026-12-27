import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  CONSUMER_SITEMAP_LASTMOD,
  consumerSitemapLastModified,
} from './consumer-sitemap-lastmod';

const sitemapSource = readFileSync(join(process.cwd(), 'app/sitemap.ts'), 'utf8');

test('consumer sitemap lastmod is a content day, not generation time', () => {
  assert.equal(consumerSitemapLastModified(''), '2026-12-22');
  assert.equal(consumerSitemapLastModified('/moving-calculator'), '2026-12-23');
  assert.equal(consumerSitemapLastModified('/resources/scams'), '2026-12-26');
  assert.equal(consumerSitemapLastModified('/florida'), '2026-07-01');
  assert.equal(consumerSitemapLastModified('/privacy-policy'), '2026-07-01');
  assert.equal(consumerSitemapLastModified('/moving-to/florida'), '2026-06-29');
  assert.equal(consumerSitemapLastModified('/about/methodology'), '2026-12-22');
  assert.equal(consumerSitemapLastModified('/for-movers'), '2026-12-21');
  assert.doesNotMatch(sitemapSource, /lastModified:\s*new Date\(\)/);
  assert.match(sitemapSource, /consumerSitemapLastModified/);
  assert.match(sitemapSource, /'\/about\/methodology'/);
  assert.match(sitemapSource, /'\/for-movers'/);
  assert.match(sitemapSource, /Quote Check results stay in the browser/);
  assert.match(sitemapSource, /indexableCoreRoutes/);
  assert.doesNotMatch(sitemapSource, /move-quote-check\/report/);
  assert.doesNotMatch(sitemapSource, /['"`]\/ask['"`]/);
  assert.doesNotMatch(sitemapSource, /['"`]\/my-move['"`]/);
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
