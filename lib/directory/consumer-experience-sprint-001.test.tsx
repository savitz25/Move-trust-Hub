/**
 * MOVE-CONSUMER-EXPERIENCE-SPRINT-001: consumer journey quick fixes.
 * 1 Regional filter retired · 2 county filter before pagination/counts (Florida → Broward)
 * 3 guest saved-mover removal · 4 route guide review CTA · 5 navigation wording.
 */
import React from 'react';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  companyHeadquartersCountySlugs,
  companyMatchesCoverageFilter,
  normalizeCoverageFilter,
} from '@/lib/directory/coverage-filter';
import { directoryFiltersFromSearchParams } from '@/lib/directory/build-directory-api-query';
import { filterCompanies } from '@/lib/directory/filter-companies';
import { resolvedHeadquartersCountySlugs } from '@/lib/directory/headquarters-county-resolver';
import {
  countyCandidateOr,
  countyCandidateRowMatches,
} from '@/lib/directory/query-db-directory-page';
import { liveNameView, recordLiveNames } from '@/lib/save-my-move/live-name-cache';
import { TrustToolsBar } from '@/components/seo/trust-tools-bar';
import { GuideFooter } from '@/components/resources/guide-footer';
import { MOVE_MEGA_NAV } from '@/lib/nav/move-mega-menu-config';
import { HOW_WE_VET_LABEL } from '@/lib/trust/vetting-criteria';
import type { Company } from '@/types';

Object.assign(globalThis, { React });

function company(partial: Partial<Company>): Company {
  return {
    id: partial.id ?? 'c1',
    slug: partial.slug ?? partial.id ?? 'c1',
    name: partial.name ?? 'Example',
    shortDescription: '',
    description: '',
    headquarters: 'Boise, ID',
    website: '',
    usdotNumber: '123',
    mcNumber: '',
    fmcsaSafetyRating: 'Not Rated',
    fmcsaComplaints: 0,
    fmcsaShipments: 0,
    bbbRating: 'NR',
    bbbAccredited: false,
    overallRating: 0,
    reviewCount: 0,
    reputationScore: 0,
    yearsInBusiness: 0,
    avgPricePerMove: 0,
    priceRange: '',
    coverage: '' as unknown as Company['coverage'],
    services: ['Carrier'],
    specialties: [],
    ratingBreakdown: { fiveStar: 0, fourStar: 0, threeStar: 0, twoStar: 0, oneStar: 0 },
    isVerified: true,
    lastUpdated: '2026-12-30',
    authorityActive: true,
    outOfService: false,
    entityType: 'Carrier',
    serviceScope: 'interstate',
    ...partial,
  } as Company;
}

function local(id: string, headquarters: string, counties: string[] = []): Company {
  return company({
    id,
    name: id,
    headquarters,
    serviceScope: 'intrastate',
    services: ['Local Mover'],
    coverageCounties: counties.map((countySlug) => ({ stateSlug: 'florida', countySlug })),
  });
}

const BROWARD = { mode: 'state' as const, stateCode: 'FL', countySlugs: ['broward'] };
const SERVER = { headquartersCounties: resolvedHeadquartersCountySlugs };

// ── 1. Regional filter ────────────────────────────────────────────────────────
test('1: Regional coverage normalizes to Any from every entry point', () => {
  assert.deepEqual(normalizeCoverageFilter({ coverage: 'regional' }), { mode: 'any' });
  assert.deepEqual(normalizeCoverageFilter({ coverage: 'South' }), { mode: 'any' });
  assert.deepEqual(
    normalizeCoverageFilter({ coverageFilter: { mode: 'regional', region: 'South' } }),
    { mode: 'any' }
  );
  const fromUrl = directoryFiltersFromSearchParams({ coverage: 'regional', coverageRegion: 'South' });
  assert.equal(normalizeCoverageFilter(fromUrl).mode, 'any');
});

test('1: national, state and county filtering still resolve', () => {
  assert.equal(normalizeCoverageFilter({ coverage: 'national' }).mode, 'national');
  assert.deepEqual(directoryFiltersFromSearchParams({ coverage: 'national' }).coverageFilter, {
    mode: 'national',
    region: null,
    stateCode: null,
    countySlugs: [],
  });
  const county = normalizeCoverageFilter(
    directoryFiltersFromSearchParams({ coverage: 'state', state: 'FL', counties: 'broward' })
  );
  assert.equal(county.mode, 'state');
  assert.equal(county.stateCode, 'FL');
  assert.deepEqual(county.countySlugs, ['broward']);
});

test('1: the coverage control no longer renders a Regional option', () => {
  const src = readFileSync('components/directory/directory-coverage-filter.tsx', 'utf8');
  assert.doesNotMatch(src, /label: 'Regional'/);
  assert.doesNotMatch(src, /REGIONAL_COVERAGE_OPTIONS/);
  assert.match(src, /label: 'National'/);
  assert.match(src, /label: 'State \/ County'/);
});

// ── 2. County filter (Florida → Broward) ─────────────────────────────────────
test('2: Broward keeps assigned and Broward-headquartered movers only', () => {
  const rows = [
    local('ocala-local', 'OCALA, FL'),
    local('jacksonville-local', 'JACKSONVILLE, FL'),
    local('pompano-local', 'POMPANO BEACH, FL'),
    local('fort-lauderdale-local', 'FORT LAUDERDALE, FL'),
    local('assigned-local', '12201 NW 35th St, Coral Springs, FL 33065', ['broward', 'palm-beach']),
    local('palm-only-local', 'Jupiter, FL', ['palm-beach']),
    company({ id: 'assigned-interstate', headquarters: 'Davie, FL', coverageCounties: [{ stateSlug: 'florida', countySlug: 'broward' }] }),
    company({ id: 'national-unassigned', coverage: 'Nationwide' as unknown as Company['coverage'], headquarters: 'Miami, FL' }),
  ];
  const kept = rows.filter((c) => companyMatchesCoverageFilter(c, BROWARD, SERVER)).map((c) => c.id);
  assert.deepEqual(kept.sort(), ['assigned-interstate', 'assigned-local', 'fort-lauderdale-local', 'pompano-local']);
});

test('2: county count and pages come from the filtered set', () => {
  const rows = [
    local('a-ocala', 'OCALA, FL'),
    ...Array.from({ length: 30 }, (_, i) => local(`broward-${String(i).padStart(2, '0')}`, 'HOLLYWOOD, FL')),
  ];
  const filtered = filterCompanies(rows, { coverageFilter: BROWARD, state: 'FL', counties: ['broward'] }, SERVER);
  assert.equal(filtered.length, 30);
  assert.ok(filtered.every((c) => c.id.startsWith('broward-')));
});

test('2: headquarters county resolution stays inside the selected state', () => {
  assert.deepEqual(resolvedHeadquartersCountySlugs({ headquarters: 'POMPANO BEACH, FL' }, 'FL'), ['broward']);
  assert.deepEqual(resolvedHeadquartersCountySlugs({ headquarters: 'POMPANO BEACH, FL' }, 'GA'), []);
  assert.deepEqual(resolvedHeadquartersCountySlugs({ headquarters: 'OCALA, FL' }, 'FL'), ['marion']);
  assert.deepEqual(resolvedHeadquartersCountySlugs({ headquarters: '' }, 'FL'), []);
  // Client-safe default: county seat match, never "anywhere in the state".
  assert.deepEqual(companyHeadquartersCountySlugs({ headquarters: 'FORT LAUDERDALE, FL' }, 'FL'), ['broward']);
  assert.equal(
    companyMatchesCoverageFilter(local('ocala-local', 'OCALA, FL'), BROWARD),
    false
  );
});

test('2: the client-safe coverage module does not import the markets table', () => {
  const src = readFileSync('lib/directory/coverage-filter.ts', 'utf8');
  assert.doesNotMatch(src, /resolve-from-headquarters|destinations\/markets/);
  const counties = readFileSync('lib/destinations/counties-for-city.ts', 'utf8');
  assert.doesNotMatch(counties, /markets/);
});

test('2: county candidate query targets the county, not an alphabetical slice', () => {
  const or = countyCandidateOr('FL', ['broward'])!;
  assert.match(or, /coverage_counties\.cs\."\[\{\\"stateSlug\\":\\"florida\\",\\"countySlug\\":\\"broward\\"\}\]"/);
  assert.match(or, /and\(headquarters\.ilike\."\*, FL\*",or\(coverage_counties\.is\.null,coverage_counties\.eq\.\[\]\)\)/);
  assert.doesNotMatch(countyCandidateOr('FL', ['broward'], { narrowUnassigned: false })!, /and\(/);
  assert.equal(countyCandidateOr('FL', []), null);
  assert.equal(countyCandidateOr('XX1', ['broward']), null);
  assert.equal(countyCandidateOr('FL', ['broward"),x']), null);

  const row = (headquarters: string, coverage_counties: unknown = []) => ({ id: 'r', headquarters, coverage_counties });
  assert.equal(countyCandidateRowMatches(row('OCALA, FL'), 'FL', ['broward']), false);
  assert.equal(countyCandidateRowMatches(row('POMPANO BEACH, FL', null), 'FL', ['broward']), true);
  assert.equal(countyCandidateRowMatches(row('Jupiter, FL', [{ stateSlug: 'florida', countySlug: 'broward' }]), 'FL', ['broward']), true);
  assert.equal(countyCandidateRowMatches(row('HOLLYWOOD, FL', [{ stateSlug: 'florida', countySlug: 'palm-beach' }]), 'FL', ['broward']), false);
});

test('2: county path no longer pre-caps the pool before filtering', () => {
  const src = readFileSync('lib/directory/query-db-directory-page.ts', 'utf8');
  assert.doesNotMatch(src, /candidateCap/);
  assert.match(src, /queryCountyCandidateIds\(/);
});

test('2: directory shows loading feedback while a filter loads', () => {
  const client = readFileSync('components/directory/directory-client.tsx', 'utf8');
  assert.match(client, /busy=\{loadingFilter\}/);
  assert.match(client, /loadingFilter && companies\.length > 0 \? 'pointer-events-none opacity-50'/);
  const control = readFileSync('components/directory/directory-coverage-filter.tsx', 'utf8');
  assert.match(control, /data-testid="directory-coverage-loading"/);
});

// ── 3. Guest saved-mover removal ──────────────────────────────────────────────
test('3: consecutive removals keep remaining names without a new lookup', () => {
  let cache = recordLiveNames({}, ['a', 'b', 'c'], { a: 'Alpha', b: 'Bravo', c: 'Charlie' });
  // Remove "a": the rest are already known — nothing pending, names intact.
  let view = liveNameView(['b', 'c'], cache);
  assert.deepEqual(view.missing, []);
  assert.deepEqual(view.names, { b: 'Bravo', c: 'Charlie' });
  // Remove "b" right after.
  view = liveNameView(['c'], cache);
  assert.deepEqual(view.missing, []);
  assert.deepEqual(view.names, { c: 'Charlie' });
  // A slug with no live listing stays unconfirmed, not pending.
  cache = recordLiveNames(cache, ['gone'], {});
  view = liveNameView(['c', 'gone', 'new'], cache);
  assert.deepEqual(view.missing, ['new']);
  assert.deepEqual(view.names, { c: 'Charlie' });
});

test('3: guest Remove updates the list in the same render', () => {
  const src = readFileSync('components/save-my-move/my-move-dashboard.tsx', 'utf8');
  const guest = src.slice(src.indexOf('const guestShortlist'), src.indexOf('// --- Signed out, one-account mode'));
  assert.match(guest, /removeLocalSavedMover\(mover\.companySlug\);\s*markMoverUnsaved\(mover\.companySlug\);\s*\/\/[^\n]*\n\s*setLocalMovers\(listLocalSavedMovers\(\)\);/);
  assert.match(guest, /key=\{`\$\{mover\.origin \?\? 'guest'\}:\$\{mover\.companySlug\}`\}/);
  assert.match(src, /liveNameView\(/);
});

// ── 4. Route guide review CTA ─────────────────────────────────────────────────
test('4: route guides render no Leave a Review CTA; other guides keep it', () => {
  assert.doesNotMatch(renderToStaticMarkup(<TrustToolsBar showReviewLink={false} />), /Leave a Review/);
  assert.match(renderToStaticMarkup(<TrustToolsBar />), /Leave a Review/);
  const footer = renderToStaticMarkup(<GuideFooter showReviewLink={false} />);
  assert.doesNotMatch(footer, /Leave a Review/);
  for (const file of [
    'app/(move)/(marketing)/resources/routes/[slug]/page.tsx',
    'app/(move)/(marketing)/resources/routes/page.tsx',
  ]) {
    const src = readFileSync(file, 'utf8');
    const bars = src.match(/<(TrustToolsBar|GuideFooter)\b[^>]*>/gs) ?? [];
    assert.ok(bars.length > 0, file);
    for (const bar of bars) assert.match(bar, /showReviewLink=\{false\}/, `${file}: ${bar}`);
  }
});

// ── 5. Navigation wording ─────────────────────────────────────────────────────
test('5: navigation does not claim vetting movers or calculating scores', () => {
  const text = JSON.stringify(MOVE_MEGA_NAV);
  assert.doesNotMatch(text, /vet(ting|ted)?\b/i);
  assert.doesNotMatch(text, /\bscores?\b/i);
  assert.doesNotMatch(text, /how ratings/i);
  assert.match(text, /How we research movers/);
  assert.equal(HOW_WE_VET_LABEL, 'See how we research movers');
  assert.doesNotMatch(readFileSync('app/(move)/companies/page.tsx', 'utf8'), /how we vet/i);
});
