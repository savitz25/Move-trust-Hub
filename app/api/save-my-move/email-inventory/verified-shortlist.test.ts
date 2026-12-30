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
import type { Company } from '@/types';
import {
  resolveShortlistMovers,
  verifiedShortlistNames,
} from './route';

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
