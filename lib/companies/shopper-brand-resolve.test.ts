import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  companyMatchesShopperBrandUsdot,
  resolveDirectOrShopperBrand,
  shopperBrandForRequestedSlug,
} from './shopper-brand';

type Row = { slug: string; usdotNumber: string; name: string };

test('brand slugs and aliases load dot-usdot only when the USDOT matches', async () => {
  const mayflower: Row = {
    slug: 'dot-125563',
    usdotNumber: '125563',
    name: 'AERO MAYFLOWER TRANSIT COMPANY LLC',
  };
  const navl: Row = {
    slug: 'dot-70851',
    usdotNumber: '070851',
    name: 'NORTH AMERICAN VAN LINES LLC',
  };
  const rows = new Map<string, Row>([
    ['dot-125563', mayflower],
    ['dot-70851', navl],
  ]);
  const calls: string[] = [];
  const load = async (key: string) => {
    calls.push(key);
    return rows.get(key);
  };

  assert.equal(shopperBrandForRequestedSlug('mayflower-transit')?.usdot, '125563');
  assert.equal(shopperBrandForRequestedSlug('north-american-van-lines')?.usdot, '70851');
  assert.equal(shopperBrandForRequestedSlug('70851'), null);
  assert.equal(shopperBrandForRequestedSlug('125563'), null);

  const may = await resolveDirectOrShopperBrand('mayflower-transit', load);
  assert.equal(may, mayflower);
  assert.equal(companyMatchesShopperBrandUsdot(mayflower, shopperBrandForRequestedSlug('mayflower-transit')!), true);
  assert.deepEqual(calls, ['mayflower-transit', 'dot-125563']);

  calls.length = 0;
  const north = await resolveDirectOrShopperBrand('north-american-van-lines', load);
  assert.equal(north, navl);
  assert.deepEqual(calls, ['north-american-van-lines', 'dot-70851']);

  calls.length = 0;
  assert.equal(await resolveDirectOrShopperBrand(' mayflower ', load), mayflower);
  assert.deepEqual(calls, ['mayflower', 'dot-125563']);

  calls.length = 0;
  assert.equal(
    await resolveDirectOrShopperBrand('directory-north-american-van-lines', load),
    navl
  );
  assert.deepEqual(calls, ['directory-north-american-van-lines', 'dot-70851']);

  calls.length = 0;
  assert.equal(await resolveDirectOrShopperBrand('Mayflower-Transit', load), mayflower);
  assert.deepEqual(calls, ['Mayflower-Transit', 'dot-125563']);

  rows.set('dot-125563', { ...mayflower, usdotNumber: '72029' });
  calls.length = 0;
  assert.equal(await resolveDirectOrShopperBrand('mayflower-transit', load), undefined);
  assert.deepEqual(calls, ['mayflower-transit', 'dot-125563']);

  rows.set('dot-70851', { ...navl, usdotNumber: '173472' });
  calls.length = 0;
  assert.equal(await resolveDirectOrShopperBrand('north-american-van-lines', load), undefined);
  assert.deepEqual(calls, ['north-american-van-lines', 'dot-70851']);

  rows.set('dot-125563', mayflower);
  rows.set('dot-70851', navl);
  const direct: Row = {
    slug: 'mayflower-transit',
    usdotNumber: '999111',
    name: 'Direct row stays',
  };
  rows.set('mayflower-transit', direct);
  calls.length = 0;
  assert.equal(await resolveDirectOrShopperBrand('mayflower-transit', load), direct);
  assert.deepEqual(calls, ['mayflower-transit']);

  calls.length = 0;
  assert.equal(await resolveDirectOrShopperBrand('some-other-mover', load), undefined);
  assert.deepEqual(calls, ['some-other-mover']);

  calls.length = 0;
  assert.equal(await resolveDirectOrShopperBrand('70851', load), undefined);
  assert.deepEqual(calls, ['70851']);

  calls.length = 0;
  assert.equal(await resolveDirectOrShopperBrand('   ', load), undefined);
  assert.deepEqual(calls, []);
});

test('profile lookup uses the brand fallback without a new publication filter', () => {
  const source = readFileSync(new URL('../data-server.ts', import.meta.url), 'utf8');
  const start = source.indexOf('export const getCompanyBySlugAsync');
  const end = source.indexOf('function preferCanonicalSlugIdentity', start);
  assert.ok(start >= 0 && end > start);
  const body = source.slice(start, end);
  assert.match(body, /resolveDirectOrShopperBrand\(requested,/);
  assert.equal(body.includes('isIdentityHeldCompany'), false);
  assert.equal(body.includes('isContainedPublicCompany'), false);
});
