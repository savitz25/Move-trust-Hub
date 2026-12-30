import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { HOMEPAGE_SEO_DESCRIPTION, HOMEPAGE_SEO_TITLE } from '../seo/destination-seo';
import { homepageFaqItems } from '../seo/schemas';
import { MOVE_HOME_H1 } from './home-types';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

function read(rel: string) {
  return readFileSync(join(root, rel), 'utf8');
}

test('homepage uses a single intelligence H1 and keeps planner as H2/H3', () => {
  const page = read('app/(move)/page.tsx');
  const home = read('components/home-page.tsx');
  const hero = read('components/home/home-intel-hero.tsx');
  assert.match(home, /HomeIntelHero/);
  assert.match(hero, /MOVE_HOME_H1/);
  assert.equal(MOVE_HOME_H1, 'Check your mover before you pay a deposit.');
  assert.match(hero, /Look up a mover/);
  assert.match(hero, /No paid rankings/);
  assert.doesNotMatch(hero, /Explore Moving Intelligence/);
  assert.equal((hero.match(/<h1\b/g) ?? []).length, 1);
  assert.doesNotMatch(hero, /Where are you going\?/);
  assert.match(page, /robots: \{ index: true, follow: true \}/);
  assert.match(page, /canonical/);
});

test('homepage FAQ no longer teaches reputation ranking', () => {
  const blob = JSON.stringify(homepageFaqItems);
  assert.doesNotMatch(blob, /reputation score/i);
  assert.doesNotMatch(blob, /filter by reputation/i);
  assert.doesNotMatch(blob, /best mover/i);
  assert.doesNotMatch(blob, /recommended movers/i);
});

test('homepage SEO does not claim safety census or rankings', () => {
  assert.match(HOMEPAGE_SEO_TITLE, /research/i);
  assert.doesNotMatch(HOMEPAGE_SEO_TITLE, /best/i);
  assert.doesNotMatch(HOMEPAGE_SEO_DESCRIPTION, /reputation/i);
  assert.doesNotMatch(HOMEPAGE_SEO_DESCRIPTION, /national safety/i);
  assert.match(HOMEPAGE_SEO_DESCRIPTION, /No lead forms, no paid rankings/);
});

test('intelligence homepage source does not import reputation_score', () => {
  const files = [
    'lib/intelligence/home-assemble.ts',
    'lib/intelligence/home-snapshot.ts',
    'lib/intelligence/home-types.ts',
    'components/home-page.tsx',
    'components/intelligence/MoveNationalIntelligence.tsx',
    'components/home/home-intel-hero.tsx',
  ];
  for (const file of files) {
    const src = read(file);
    assert.doesNotMatch(src, /reputation_score/);
    assert.doesNotMatch(src, /\bTrust Score\b|\bSafety Score\b|\bFraud Score\b|\bRisk Meter\b/);
    assert.doesNotMatch(src, /\bbest movers\b|\btop movers\b|\brecommended movers\b/i);
  }
});

test('mature tool routes remain linked from homepage surfaces', () => {
  const home = read('components/home-page.tsx') + read('components/home/home-tools-section.tsx') +
    read('components/home/home-intel-hero.tsx') +
    read('components/intelligence/MoveNationalIntelligence.tsx');
  const showcase = read('components/intelligence/MoveEvidenceShowcase.tsx');
  const stateModel = read('lib/intelligence/move-home-evidence-inventory.ts');
  const surfaces = home + showcase + stateModel;
  for (const href of ['/verify-dot', '/compare', '/moving-calculator', '/my-move', '/companies', '/local-movers', '/florida']) {
    assert.match(surfaces, new RegExp(href.replace('/', '\\/')));
  }
});

test('homepage does not mount the calculator coach over the intelligence H1', () => {
  const coach = read('components/ux/move-coach-tip.tsx');
  assert.match(coach, /pathname === '\/'/);
});

test('planner is rendered once in the plan section, not duplicated in the hero', () => {
  const hero = read('components/home/home-intel-hero.tsx');
  const plan = read('components/home/home-plan-section.tsx');
  assert.doesNotMatch(hero, /HeroRouteForm/);
  assert.match(plan, /<HeroRouteForm/);
  assert.equal((plan.match(/<HeroRouteForm/g) ?? []).length, 1);
});

test('homepage does not mount Featured Review Highlights', () => {
  const home = read('components/home-page.tsx');
  assert.doesNotMatch(home, /HomeBelowFoldReviews/);
  assert.doesNotMatch(home, /Featured review highlights/);
});

test('FMCSA clock copy is latest observed refresh, not whole-cohort as-of', () => {
  const intel = read('components/intelligence/MoveNationalIntelligence.tsx');
  assert.doesNotMatch(intel, /Directory FMCSA flags as of/);
  assert.match(intel, /Latest observed FMCSA refresh/);
  assert.match(intel, /not the as-of date for every profile/);
  assert.match(intel, /Refresh age is not quality/);
});

test('Compare tool copy is evidence-oriented, not ratings-as-quality', () => {
  const tools = read('components/home/home-tools-section.tsx');
  assert.doesNotMatch(tools, /licensing, ratings, and services/);
  assert.match(tools, /licensing, identity, and services/);
});

test('footer methodology label keeps the scoring-firewall href', () => {
  const hub = read('lib/hub/config.ts');
  assert.match(hub, /href: '\/about\/methodology', label: 'Research methodology'/);
  assert.doesNotMatch(hub, /How We Vet Movers/);
});

test('homepage section order puts the four doors after the hero, then the playbook and FAQ', () => {
  const home = read('components/home-page.tsx');
  const heroAt = home.indexOf('<HomeIntelHero');
  const doorsAt = home.indexOf('<HomeFrontDoors');
  const playbookAt = home.indexOf('<HomePlaybook');
  const evidenceAt = home.indexOf('href="/evidence"');
  const faqAt = home.indexOf('<FaqSection');
  const networkAt = home.lastIndexOf('<NetworkTrustBlock');
  assert.ok(heroAt > 0 && doorsAt > heroAt && playbookAt > doorsAt && evidenceAt > playbookAt && faqAt > evidenceAt && networkAt > faqAt);
  assert.equal(home.indexOf('MoveEvidenceShowcase'), -1);
  assert.equal(home.indexOf('MoveNationalIntelligence'), -1);
  assert.equal(home.indexOf('HomeSourcesSection'), -1);
  assert.equal(home.indexOf('HomeBelowFoldReviews'), -1);
  const doors = read('components/home/home-front-doors.tsx');
  assert.match(doors, /Research movers/);
  assert.match(doors, /See who is a carrier and who is a broker, then open the official record\./);
  assert.match(doors, /href: '\/companies'/);
  assert.match(doors, /Verify a USDOT/);
  assert.match(doors, /Look up a number and open the official FMCSA record\./);
  assert.match(doors, /href: '\/verify-dot'/);
  assert.match(doors, /Quote Check/);
  assert.match(doors, /Check an estimate for missing identity, deposits, and payment terms\./);
  assert.match(doors, /href: '\/tools\/move-quote-check'/);
  assert.match(doors, /Move Plan/);
  assert.match(doors, /Build one inventory and a shortlist\. You send it\. We don’t\./);
  assert.match(doors, /href: '\/my-move'/);
  assert.match(doors, /You decide\. Order is not a ranking, and a quote check is not a price score\./);
  assert.equal((doors.match(/Order is not a ranking/g) ?? []).length, 1);
  const evidence = read('app/(move)/evidence/page.tsx');
  assert.match(evidence, /MoveEvidenceShowcase/);
  assert.match(evidence, /MoveNationalIntelligence/);
  assert.match(evidence, /HomeSourcesSection/);
  assert.match(evidence, /robots: \{ index: true, follow: true \}/);
  assert.match(evidence, /\/evidence/);
  const playbook = read('components/home/home-playbook.tsx');
  const playbookTitles = [
    'Understand your move',
    'Research movers',
    'Verify official records',
    'Compare evidence',
    'Plan and save',
    'Examine the estimate',
  ];
  let playbookCursor = -1;
  for (const title of playbookTitles) {
    const at = playbook.indexOf(`title: '${title}'`);
    assert.ok(at > playbookCursor, title);
    playbookCursor = at;
  }
  assert.equal((playbook.match(/title: '/g) ?? []).length, playbookTitles.length);
});

test('upper homepage features public state-authority rosters instead of recency', () => {
  const showcase = read('components/intelligence/MoveEvidenceShowcase.tsx');
  assert.match(showcase, /family === 'STATE_AUTHORITY'/);
  assert.match(showcase, /publicationStatus === 'PUBLIC'/);
  assert.match(showcase, /property_carrier/);
  assert.match(showcase, /Review the published evidence/);
  assert.doesNotMatch(showcase, /Recently added states/);
});
