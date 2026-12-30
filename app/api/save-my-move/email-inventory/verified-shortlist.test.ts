import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildInventoryReportEmailHtml,
  buildInventoryReportEmailText,
} from '@/lib/emails/inventory-report';
import { estimateWeight, getMoveRecommendation } from '@/lib/moving-calculator/estimates';
import { groupInventoryByRoom } from '@/lib/moving-calculator/group-inventory';
import { generateInventoryPdfBase64 } from '@/lib/moving-calculator/pdf-export';
import { applyShopperBrand, resolveDirectOrShopperBrand } from '@/lib/companies/shopper-brand';
import {
  resolveShortlistMovers,
  verifiedShortlistNames,
} from '@/lib/save-my-move/verified-shortlist';
import type { Company } from '@/types';

const CALLER_ECHO = 'Caller Echo Van Lines';
const LIVE_NAME = 'Live Harbor Movers';
const HELD_NAME = 'Held Summit Van Lines';
const UNPUBLISHED_NAME = 'Unpublished Draft Cartage';

function company(
  partial: Pick<Company, 'id' | 'slug' | 'name' | 'usdotNumber' | 'publicationState'>
): Company {
  return {
    shortDescription: '',
    description: '',
    foundedYear: 2000,
    headquarters: 'Dallas, TX',
    website: '',
    mcNumber: '',
    fmcsaLegalName: partial.name,
    fmcsaSafetyRating: 'Not Rated',
    fmcsaComplaints: 0,
    fmcsaShipments: 0,
    bbbRating: 'NR',
    bbbAccredited: false,
    overallRating: 0,
    reviewCount: 0,
    reputationScore: 0,
    yearsInBusiness: 10,
    avgPricePerMove: 0,
    priceRange: '',
    coverage: 'Continental US',
    services: ['Carrier'],
    specialties: [],
    ratingBreakdown: { fiveStar: 0, fourStar: 0, threeStar: 0, twoStar: 0, oneStar: 0 },
    isVerified: true,
    lastUpdated: '2026-01-01',
    ...partial,
  };
}

test('held and unpublished slugs stay out of the email and the PDF', async () => {
  const routeSource = readFileSync(new URL('./route.ts', import.meta.url), 'utf8');
  assert.equal(routeSource.includes('body.shortlistNames'), false);
  assert.equal(routeSource.includes('emptyShortlistMoverCard'), false);
  const exported = [...routeSource.matchAll(/^export\s+(?:async\s+)?(?:function|const)\s+(\w+)/gm)].map(
    (match) => match[1]
  );
  assert.deepEqual(exported, ['runtime', 'POST']);

  const live = company({
    id: 'live',
    slug: 'live-harbor',
    name: LIVE_NAME,
    usdotNumber: '1000001',
    publicationState: 'PUBLISHABLE',
  });
  const held = company({
    id: 'held',
    slug: 'held-summit',
    name: HELD_NAME,
    usdotNumber: '72029',
    publicationState: 'PUBLISHABLE',
  });
  const unpublished = company({
    id: 'draft',
    slug: 'unpublished-draft',
    name: UNPUBLISHED_NAME,
    usdotNumber: '2000002',
    publicationState: 'REVIEW_REQUIRED',
  });
  const bySlug = new Map([live, held, unpublished].map((row) => [row.slug, row]));

  const empty = await resolveShortlistMovers([], {
    loadCompany: async () => {
      throw new Error('no slugs must not load');
    },
    loadPhones: async () => new Map(),
  });
  assert.deepEqual(empty, []);
  assert.deepEqual(verifiedShortlistNames(empty), []);

  const loadCompany = async (slug: string) => {
    if (slug === 'broken-slug') throw new Error('load failed');
    return bySlug.get(slug) ?? null;
  };
  const dropped = await resolveShortlistMovers(['missing-slug', 'broken-slug'], {
    loadCompany,
    loadPhones: async () => new Map(),
  });
  assert.deepEqual(dropped, []);

  const cards = await resolveShortlistMovers(
    ['live-harbor', 'held-summit', 'unpublished-draft'],
    { loadCompany, loadPhones: async () => new Map() }
  );
  const shortlistNames = verifiedShortlistNames(cards);
  assert.deepEqual(shortlistNames, [LIVE_NAME]);
  assert.deepEqual(cards.map((card) => card.slug), ['live-harbor']);

  const inventory = [
    { id: 'box', name: 'Medium box', volume: 3, quantity: 2, room: 'Living room' },
  ];
  const groupedByRoom = groupInventoryByRoom(inventory);
  const totalVolume = 6;
  const recommendation = getMoveRecommendation(totalVolume);
  const emailData = {
    recipientName: 'Taylor',
    inventoryName: 'Offline inventory',
    totalVolume,
    totalWeight: estimateWeight(totalVolume),
    totalItems: 2,
    truckSize: recommendation.truck,
    moveSizeLabel: recommendation.label,
    movers: recommendation.movers,
    duration: recommendation.duration,
    groupedByRoom,
    pdfAttached: true,
    shortlistNames,
    shortlistMovers: cards,
  };
  const html = buildInventoryReportEmailHtml(emailData);
  const text = buildInventoryReportEmailText(emailData);
  const pdf = Buffer.from(
    generateInventoryPdfBase64({
      inventory,
      groupedByRoom,
      totalVolume,
      totalItems: 2,
      shortlistMovers: cards,
      inventoryName: 'Offline inventory',
    }),
    'base64'
  ).toString('latin1');

  for (const surface of [html, text, pdf]) {
    assert.match(surface, new RegExp(LIVE_NAME));
    assert.equal(surface.includes(HELD_NAME), false);
    assert.equal(surface.includes(UNPUBLISHED_NAME), false);
    assert.equal(surface.includes(CALLER_ECHO), false);
    assert.equal(surface.includes('/companies/held-summit'), false);
    assert.equal(surface.includes('/companies/unpublished-draft'), false);
  }
  assert.match(html, /\/companies\/live-harbor/);
  assert.match(pdf, /\/companies\/live-harbor/);
});

const MAYFLOWER_LEGAL = 'AERO MAYFLOWER TRANSIT COMPANY LLC';
const NAVL_LEGAL = 'NORTH AMERICAN VAN LINES LLC';
const MAYFLOWER_BRAND = 'Mayflower';
const NAVL_BRAND = 'North American Van Lines';
const HELD_MAYFLOWER = 'Held Mayflower Shell';
const HELD_NAVL = 'Held North American Shell';

function brandRow(
  slug: string,
  name: string,
  usdotNumber: string,
  publicationState: Company['publicationState']
): Company {
  return company({ id: slug, slug, name, usdotNumber, publicationState });
}

function brandLoad(rows: Map<string, Company>) {
  return async (slug: string) => {
    const row = await resolveDirectOrShopperBrand(slug, async (key) => rows.get(key) ?? null);
    if (!row) return null;
    return applyShopperBrand(row);
  };
}

function surfaces(cards: Awaited<ReturnType<typeof resolveShortlistMovers>>) {
  const inventory = [
    { id: 'box', name: 'Medium box', volume: 3, quantity: 2, room: 'Living room' },
  ];
  const groupedByRoom = groupInventoryByRoom(inventory);
  const totalVolume = 6;
  const recommendation = getMoveRecommendation(totalVolume);
  const shortlistNames = verifiedShortlistNames(cards);
  const emailData = {
    recipientName: 'Taylor',
    inventoryName: 'Offline inventory',
    totalVolume,
    totalWeight: estimateWeight(totalVolume),
    totalItems: 2,
    truckSize: recommendation.truck,
    moveSizeLabel: recommendation.label,
    movers: recommendation.movers,
    duration: recommendation.duration,
    groupedByRoom,
    pdfAttached: true,
    shortlistNames,
    shortlistMovers: cards,
  };
  return {
    shortlistNames,
    html: buildInventoryReportEmailHtml(emailData),
    text: buildInventoryReportEmailText(emailData),
    pdf: Buffer.from(
      generateInventoryPdfBase64({
        inventory,
        groupedByRoom,
        totalVolume,
        totalItems: 2,
        shortlistMovers: cards,
        inventoryName: 'Offline inventory',
      }),
      'base64'
    ).toString('latin1'),
  };
}

test('shopper brand slugs resolve into the email and PDF', async () => {
  const rows = new Map<string, Company>([
    ['dot-125563', brandRow('dot-125563', MAYFLOWER_LEGAL, '125563', 'PUBLISHABLE')],
    ['dot-70851', brandRow('dot-70851', NAVL_LEGAL, '70851', 'PUBLISHABLE')],
  ]);
  const cards = await resolveShortlistMovers(
    ['mayflower-transit', 'north-american-van-lines'],
    { loadCompany: brandLoad(rows), loadPhones: async () => new Map() }
  );
  assert.deepEqual(
    cards.map((card) => card.slug),
    ['mayflower-transit', 'north-american-van-lines']
  );
  const rendered = surfaces(cards);
  assert.deepEqual(rendered.shortlistNames, [MAYFLOWER_BRAND, NAVL_BRAND]);
  for (const surface of [rendered.html, rendered.text, rendered.pdf]) {
    assert.match(surface, new RegExp(MAYFLOWER_BRAND));
    assert.match(surface, new RegExp(NAVL_BRAND));
    assert.match(surface, /\/companies\/mayflower-transit/);
    assert.match(surface, /\/companies\/north-american-van-lines/);
    assert.equal(surface.includes(MAYFLOWER_LEGAL), false);
    assert.equal(surface.includes(NAVL_LEGAL), false);
    assert.equal(surface.includes(CALLER_ECHO), false);
  }
});

test('shopper brand slugs stay out of the email and PDF when held or unpublished', async () => {
  const unpublished = new Map<string, Company>([
    ['dot-125563', brandRow('dot-125563', MAYFLOWER_LEGAL, '125563', 'REVIEW_REQUIRED')],
    ['dot-70851', brandRow('dot-70851', NAVL_LEGAL, '70851', 'REVIEW_REQUIRED')],
  ]);
  assert.equal(
    (await resolveDirectOrShopperBrand('mayflower-transit', async (key) => unpublished.get(key) ?? null))
      ?.usdotNumber,
    '125563'
  );
  assert.equal(
    (await resolveDirectOrShopperBrand('north-american-van-lines', async (key) => unpublished.get(key) ?? null))
      ?.usdotNumber,
    '70851'
  );
  const unpublishedCards = await resolveShortlistMovers(
    ['mayflower-transit', 'north-american-van-lines'],
    { loadCompany: brandLoad(unpublished), loadPhones: async () => new Map() }
  );
  assert.deepEqual(unpublishedCards, []);
  const unpublishedSurfaces = surfaces(unpublishedCards);
  for (const surface of [unpublishedSurfaces.html, unpublishedSurfaces.text, unpublishedSurfaces.pdf]) {
    assert.equal(surface.includes(MAYFLOWER_BRAND), false);
    assert.equal(surface.includes(NAVL_BRAND), false);
    assert.equal(surface.includes(MAYFLOWER_LEGAL), false);
    assert.equal(surface.includes(NAVL_LEGAL), false);
    assert.equal(surface.includes('/companies/mayflower-transit'), false);
    assert.equal(surface.includes('/companies/north-american-van-lines'), false);
  }

  const heldDirect = new Map<string, Company>([
    ['mayflower-transit', brandRow('mayflower-transit', HELD_MAYFLOWER, '72029', 'PUBLISHABLE')],
    [
      'north-american-van-lines',
      brandRow('north-american-van-lines', HELD_NAVL, '173472', 'PUBLISHABLE'),
    ],
    ['dot-125563', brandRow('dot-125563', MAYFLOWER_LEGAL, '125563', 'PUBLISHABLE')],
    ['dot-70851', brandRow('dot-70851', NAVL_LEGAL, '70851', 'PUBLISHABLE')],
  ]);
  const heldCards = await resolveShortlistMovers(
    ['mayflower-transit', 'north-american-van-lines'],
    { loadCompany: brandLoad(heldDirect), loadPhones: async () => new Map() }
  );
  assert.deepEqual(heldCards, []);
  const heldSurfaces = surfaces(heldCards);
  for (const surface of [heldSurfaces.html, heldSurfaces.text, heldSurfaces.pdf]) {
    assert.equal(surface.includes(HELD_MAYFLOWER), false);
    assert.equal(surface.includes(HELD_NAVL), false);
    assert.equal(surface.includes(MAYFLOWER_BRAND), false);
    assert.equal(surface.includes(NAVL_BRAND), false);
    assert.equal(surface.includes('/companies/mayflower-transit'), false);
    assert.equal(surface.includes('/companies/north-american-van-lines'), false);
  }

  const mismatched = new Map<string, Company>([
    ['dot-125563', brandRow('dot-125563', HELD_MAYFLOWER, '72029', 'PUBLISHABLE')],
    ['dot-70851', brandRow('dot-70851', HELD_NAVL, '173472', 'PUBLISHABLE')],
  ]);
  assert.equal(
    await resolveDirectOrShopperBrand('mayflower-transit', async (key) => mismatched.get(key) ?? null),
    undefined
  );
  assert.equal(
    await resolveDirectOrShopperBrand(
      'north-american-van-lines',
      async (key) => mismatched.get(key) ?? null
    ),
    undefined
  );
  const mismatchedCards = await resolveShortlistMovers(
    ['mayflower-transit', 'north-american-van-lines'],
    { loadCompany: brandLoad(mismatched), loadPhones: async () => new Map() }
  );
  assert.deepEqual(mismatchedCards, []);
  const mismatchedSurfaces = surfaces(mismatchedCards);
  for (const surface of [mismatchedSurfaces.html, mismatchedSurfaces.text, mismatchedSurfaces.pdf]) {
    assert.equal(surface.includes(HELD_MAYFLOWER), false);
    assert.equal(surface.includes(HELD_NAVL), false);
    assert.equal(surface.includes(MAYFLOWER_BRAND), false);
    assert.equal(surface.includes(NAVL_BRAND), false);
  }
});
