/**
 * MOVE-SEO-CRAWL-001. Run with:
 * npx tsx --require ./scripts/stub-server-only.cjs --test components/seo/mover-links.test.tsx
 */
import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { collectBrowsePage, isDefaultBrowse } from '@/components/directory/directory-browse';
import {
  buildMoverLinks,
  groupMoversByCity,
  isFirstScreenMover,
  isListedMover,
  isMergedCompanyName,
  parameterUrlRobots,
} from '@/components/seo/mover-link-rules';
import {
  BrowseMoversByState,
  CountyMoverLinkList,
  stateBrowseLinks,
  StateMoverLinkList,
} from '@/components/seo/mover-links';
import { directoryFiltersFromSearchParams } from '@/lib/directory/build-directory-api-query';
import { STATEWIDE_ROUTES } from '@/lib/seo/statewide-routes';
import { applyProfilePublicationMap } from '@/lib/local-movers/approved-county-movers';
import { saferAuditAllowsListing } from '@/lib/local-movers/county-audit-gate';
import type { LocalMover } from '@/lib/local-movers/types';
import type { Company } from '@/types';

Object.assign(globalThis, { React });

function company(overrides: Partial<Company>): Company {
  return {
    id: 'c1',
    slug: 'acme-moving',
    name: 'Acme Moving',
    headquarters: 'HOUSTON, TX',
    usdotNumber: '1534531',
    mcNumber: '',
    entityType: 'Carrier',
    authorityActive: true,
    outOfService: false,
    usdotStatus: 'ACTIVE',
    serviceScope: 'interstate',
    services: ['Carrier'],
    householdGoodsCargoListed: null,
    saferHhgAuditCategory: null,
    fmcsaLastChecked: '2026-12-17T06:00:32.339+00:00',
    shortDescription: '',
    description: '',
    ...overrides,
  } as Company;
}

const MERGED = '1. A1 Fargo Van And Storage; 2. American Fargo';

test('merged multi-company names are recognised, numbered brands are not', () => {
  assert.equal(isMergedCompanyName(MERGED), true);
  assert.equal(isMergedCompanyName('1. 24 Moving; 2. Pink Truck Moving; 3. Skyroad Moving'), true);
  for (const name of ['1-800-Pack-Rat', '1 St Moving CORP', '2 College Brothers INC', 'Smith; Sons Moving']) {
    assert.equal(isMergedCompanyName(name), false, name);
  }
});

test('listed movers follow the Move Plan shortlist rule', () => {
  assert.equal(isListedMover(company({})), true);
  assert.equal(isListedMover(company({ entityType: 'Broker', services: ['Broker'] })), false);
  assert.equal(isListedMover(company({ outOfService: true })), false);
  assert.equal(isListedMover(company({ householdGoodsCargoListed: false })), false);
  assert.equal(isListedMover(company({ saferHhgAuditCategory: 'unverified' })), false);
  assert.equal(isListedMover(company({ saferHhgAuditCategory: 'authorized_hhg_mover' })), true);
  assert.equal(isListedMover(company({ name: MERGED })), false);
});

test('first screen excludes movers with no USDOT number and merged names', () => {
  const local = company({ usdotNumber: '', serviceScope: 'intrastate', entityType: null, authorityActive: null });
  assert.equal(isListedMover(local), true);
  assert.equal(isFirstScreenMover(local), false);
  assert.equal(isFirstScreenMover(company({ name: MERGED })), false);
  assert.equal(isFirstScreenMover(company({})), true);
});

test('links are placed by recorded headquarters and are never guessed', () => {
  const links = buildMoverLinks([
    company({ id: '1', slug: 'houston', name: 'Bravo' }),
    company({ id: '2', slug: 'city-only', name: 'Alpha', headquarters: 'Madison' }),
    company({
      id: '3', slug: 'from-address', name: 'Charlie', headquarters: 'Gainesville',
      physicalAddress: '1 Main St, Gainesville, FL 32601',
    }),
    company({
      id: '4', slug: 'other-address', name: 'Delta', headquarters: 'Madison',
      physicalAddress: '1 Main St, Chicago, IL 60601',
    }),
    company({ id: '5', slug: 'not-indexable', name: 'Echo', indexable: false }),
    company({ id: '6', slug: 'merged', name: MERGED }),
    company({ id: '7', slug: 'never-checked', name: 'Foxtrot', fmcsaLastChecked: null }),
  ]);
  assert.deepEqual(
    links.map((link) => [link.slug, link.city, link.state, link.countySlug]),
    [
      ['city-only', 'Madison', null, null],
      ['houston', 'Houston', 'TX', 'harris'],
      ['from-address', 'Gainesville', 'FL', 'alachua'],
      ['other-address', 'Madison', null, null],
    ]
  );
});

test('county comes from the ZIP, and a street fragment is never shown as a city', () => {
  const links = buildMoverLinks([
    company({
      id: '1', slug: 'addison', name: 'Alpha', headquarters: 'ADDISON, TX',
      physicalAddress: '10 Main St, Addison, TX 75001',
    }),
    company({
      id: '2', slug: 'street', name: 'Bravo', headquarters: '9716 Pulaski Highway, MD',
      physicalAddress: '9716 Pulaski Highway, Baltimore, MD 21220',
    }),
    company({ id: '3', slug: 'street-only', name: 'Charlie', headquarters: '108, VA' }),
    company({
      id: '4', slug: 'disagrees', name: 'Delta', headquarters: 'HOUSTON, TX',
      physicalAddress: '1 Main St, Chicago, IL 60601',
    }),
  ]);
  assert.deepEqual(
    links.map((link) => [link.slug, link.city, link.state, link.countySlug]),
    [
      ['addison', 'Addison', 'TX', 'dallas'],
      ['street', 'Baltimore', 'MD', 'baltimore'],
      ['street-only', null, 'VA', null],
      ['disagrees', 'Houston', 'TX', 'harris'],
    ]
  );
});

test('state list is grouped by city, A to Z, as plain anchors', () => {
  const movers = buildMoverLinks([
    company({ id: '1', slug: 'zed', name: 'Zed Movers' }),
    company({ id: '2', slug: 'able', name: 'Able Movers' }),
    company({ id: '3', slug: 'austin', name: 'Mid Movers', headquarters: 'Austin, TX' }),
  ]);
  assert.deepEqual(groupMoversByCity(movers).map((group) => group.city), ['Austin', 'Houston']);
  const html = renderToStaticMarkup(<StateMoverLinkList stateSlug="texas" stateName="Texas" movers={movers} />);
  assert.ok(html.includes('Movers in Texas'));
  assert.deepEqual(
    [...html.matchAll(/<a href="([^"]+)"/g)].map((match) => match[1]),
    ['/companies/austin', '/companies/able', '/companies/zed']
  );
  assert.equal(renderToStaticMarkup(<StateMoverLinkList stateSlug="texas" stateName="Texas" movers={[]} />), '');
});

test('county list shows name, role and city', () => {
  const movers = buildMoverLinks([company({ entityType: 'Carrier / Broker' })]);
  const html = renderToStaticMarkup(<CountyMoverLinkList countyLabel="Harris County" movers={movers} />);
  assert.match(html, /<a href="\/companies\/acme-moving">Acme Moving<\/a> · Carrier \/ Broker · Houston/);
});

test('browse block links 50 states to pages that exist', () => {
  const links = stateBrowseLinks();
  assert.equal(links.length, 50);
  assert.deepEqual(
    links.filter((link) => link.href.startsWith('/local-movers/')).map((link) => link.href),
    ['/local-movers/arizona', '/local-movers/delaware', '/local-movers/maine', '/local-movers/new-hampshire']
  );
  for (const { href } of links.filter((link) => !link.href.startsWith('/local-movers/'))) {
    assert.ok(existsSync(`app/(move)${href}/page.tsx`) || existsSync(`app${href}/page.tsx`), href);
  }
  assert.equal((renderToStaticMarkup(<BrowseMoversByState />).match(/<a href=/g) ?? []).length, 50);
});

test('every state root page and both local-movers pages render the mover links', () => {
  for (const route of STATEWIDE_ROUTES) {
    const grouped = `app/(move)${route}/page.tsx`;
    const source = readFileSync(existsSync(grouped) ? grouped : `app${route}/page.tsx`, 'utf8');
    assert.ok(source.includes(`<StateMoverLinks stateSlug="${route.slice(1)}"`), route);
  }
  const base = 'app/(move)/(marketing)/local-movers/[stateSlug]';
  assert.match(readFileSync(`${base}/page.tsx`, 'utf8'), /<StateMoverLinks stateSlug=\{state\.slug\}/);
  assert.match(readFileSync(`${base}/[countySlug]/page.tsx`, 'utf8'), /<CountyMoverLinks/);
});

test('parameter URLs keep the clean canonical and are noindex,follow', async () => {
  assert.deepEqual(parameterUrlRobots({}), { noIndex: false });
  assert.deepEqual(parameterUrlRobots({ add: '' }), { noIndex: false });
  assert.deepEqual(parameterUrlRobots({ add: ['a', 'b'] }), { noIndex: true });
  const pages = [
    ['compare', await import('@/app/(move)/compare/page'), { add: 'acme-moving' }],
    ['colorado', await import('@/app/(move)/colorado/page'), { permit: '123' }],
    ['virginia', await import('@/app/(move)/virginia/page'), { authority: '123' }],
  ] as const;
  for (const [slug, page, params] of pages) {
    const generate = page.generateMetadata as (props: { searchParams: Promise<object> }) => Promise<{
      alternates?: { canonical?: unknown };
      robots?: unknown;
    }>;
    const clean = await generate({ searchParams: Promise.resolve({}) });
    const withParams = await generate({ searchParams: Promise.resolve(params) });
    for (const meta of [clean, withParams]) {
      assert.equal(meta.alternates?.canonical, `https://www.movetrusthub.com/${slug}`);
    }
    assert.deepEqual(clean.robots, { index: true, follow: true }, slug);
    assert.deepEqual(withParams.robots, { index: false, follow: true }, slug);
  }
});

test('only an unsearched, unfiltered directory is the default browse', () => {
  const browse = (query: string) =>
    isDefaultBrowse(directoryFiltersFromSearchParams(Object.fromEntries(new URLSearchParams(query))));
  for (const query of ['', 'offset=0&limit=24&sort=name', 'sort=rating']) assert.equal(browse(query), true, query);
  for (const query of [
    'search=fargo', 'services=Local%20Mover', 'state=TX', 'coverage=national', 'minRating=4',
    'maxPrice=5000', 'verified=true', 'full=true', 'bbbMin=A', 'hqState=TX',
  ]) assert.equal(browse(query), false, query);
});

test('browse paging skips rejected rows without repeating or losing a mover', async () => {
  const rows = Array.from({ length: 103 }, (_, index) => ({ slug: `m${index}`, ok: index % 3 !== 0 }));
  const read = async (offset: number, limit: number) => ({
    companies: rows.slice(offset, offset + limit),
    hasMore: offset + limit < rows.length,
  });
  const seen: string[] = [];
  let cursor: number | null = 0;
  let calls = 0;
  while (cursor !== null && calls < 50) {
    const page: { companies: { slug: string }[]; nextCursor: number | null } = await collectBrowsePage({
      cursor, limit: 10, chunk: 7, maxReads: 6, read, keep: (row) => row.ok,
    });
    seen.push(...page.companies.map((row) => row.slug));
    cursor = page.nextCursor;
    calls += 1;
  }
  assert.deepEqual(seen, rows.filter((row) => row.ok).map((row) => row.slug));
});

test('/companies browses confirmed movers, says "How we check" and keeps the anchor', () => {
  const page = readFileSync('app/(move)/companies/page.tsx', 'utf8');
  assert.match(page, /loadDirectoryBrowsePage/);
  assert.match(page, /<BrowseMoversByState/);
  assert.match(page, /#how-we-vet"[\s\S]{0,120}How we check/);
  assert.doesNotMatch(page, /how we vet/i);
});

test('an audit on file lists authorized household-goods movers only, in-state records included', () => {
  const inState = { serviceScope: 'intrastate', authorityActive: false } as const;
  assert.equal(isListedMover(company(inState)), true);
  for (const category of [
    'not_authorized_or_oos',
    'unknown_inactive_record',
    'unclassified',
    'general_freight_only',
    'broker_hhg_only',
    'hhg_freight_forwarder',
    'unverified',
  ] as const) {
    assert.equal(isListedMover(company({ ...inState, saferHhgAuditCategory: category })), false, category);
  }
});

test('county sections drop audited companies that are not authorized movers', () => {
  const raw = (category: string, usdot = '1534531') => ({ _safer_hhg_audit: { category, usdot } });
  assert.equal(saferAuditAllowsListing(null, '1534531'), true);
  assert.equal(saferAuditAllowsListing({ legalName: 'ACME' }, '1534531'), true);
  assert.equal(saferAuditAllowsListing(raw('authorized_hhg_mover'), '1534531'), true);
  assert.equal(saferAuditAllowsListing(raw('general_freight_only'), '1534531'), false);
  assert.equal(saferAuditAllowsListing(raw('authorized_hhg_mover', '999'), '1534531'), false);

  const seed = (slug: string) => ({ id: slug, name: slug, profileSlug: slug }) as LocalMover;
  const facts = (auditAllowsListing: boolean) => ({
    publicationState: null,
    headquarters: null,
    auditAllowsListing,
  });
  const listed = applyProfilePublicationMap(
    [seed('kept'), seed('dropped')],
    new Map([
      ['kept', facts(true)],
      ['dropped', facts(false)],
    ])
  );
  assert.deepEqual(listed.map((mover) => mover.profileSlug), ['kept']);
});
