// node --test tests/my-move-shortlist.browser.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('tsx'))('esbuild');

const carriers = Array.from({ length: 12 }, (_, index) => ({
  slug: `carrier-${index + 1}`,
  name: `Carrier ${String(index + 1).padStart(2, '0')}`,
  headquarters: 'NEWARK, NJ',
  overallRating: 0,
  reviewCount: 0,
  reputationScore: 0,
  isVerified: true,
  usdotNumber: String(1000 + index),
  mcNumber: String(2000 + index),
  shortDescription: 'Interstate carrier',
  services: ['Carrier'],
  coverageTier: 'state',
  entityType: 'Carrier',
  authorityNote: 'Household mover authority confirmed on FMCSA SAFER, checked Dec 23, 2026',
  shortlistRole: 'carrier',
  saferUrl: `https://safer.fmcsa.dot.gov/query.asp?query_string=${1000 + index}`,
}));

const brokers = [
  {
    slug: 'broker-1',
    name: 'Broker One',
    headquarters: 'NEWARK, NJ',
    overallRating: 0,
    reviewCount: 0,
    reputationScore: 0,
    isVerified: true,
    usdotNumber: '3001',
    mcNumber: '4001',
    shortDescription: 'Broker',
    services: ['Broker'],
    coverageTier: 'state',
    entityType: 'Broker',
    authorityNote: 'Household-goods broker authority confirmed on FMCSA SAFER, checked Dec 23, 2026',
    shortlistRole: 'broker',
    saferUrl: 'https://safer.fmcsa.dot.gov/query.asp?query_string=3001',
  },
  {
    slug: 'cherry-hill-broker',
    name: 'Cherry Hill Broker Services',
    headquarters: 'CHERRY HILL, NJ',
    overallRating: 0,
    reviewCount: 0,
    reputationScore: 0,
    isVerified: true,
    usdotNumber: '4094266',
    mcNumber: '1560398',
    shortDescription: 'Federally authorized interstate household-goods broker',
    services: ['Broker'],
    coverageTier: 'state',
    entityType: 'Broker',
    authorityNote: 'Household-goods broker authority confirmed on FMCSA SAFER, checked Dec 23, 2026',
    shortlistRole: 'broker',
    saferUrl: 'https://safer.fmcsa.dot.gov/query.asp?query_string=4094266',
  },
];

const stubs = {
  'next/link': `import React from 'react'; export default function Link({prefetch, children, ...props}) { return <a {...props}>{children}</a>; }`,
  '@/components/save-my-move/save-my-move-provider': `export const useSaveMyMove = () => ({ user: null, loading: false, savedMoverSlugs: new Set(), isMoverSaved: () => false, markMoverSaved: () => {}, markMoverUnsaved: () => {}, openSaveModal: () => {}, requireAuth: () => false });`,
};

const plugin = {
  name: 'my-move-isolation',
  setup(build) {
    build.onResolve({ filter: /.*/ }, (args) =>
      stubs[args.path] ? { path: args.path, namespace: 'fixture' } : undefined
    );
    build.onLoad({ filter: /.*/, namespace: 'fixture' }, (args) => ({
      contents: stubs[args.path],
      loader: 'jsx',
      resolveDir: process.cwd(),
    }));
  },
};

async function bundle() {
  return (
    await build({
      stdin: {
        contents: `
          import React from 'react';
          import { createRoot } from 'react-dom/client';
          import { ConnectedMoveWorkspace } from './components/my-move-plan/connected-workspace';
          const params = new URLSearchParams(location.search);
          createRoot(document.getElementById('root')).render(
            <ConnectedMoveWorkspace initialFrom={params.get('from') || ''} initialTo={params.get('to') || ''} />
          );
        `,
        resolveDir: process.cwd(),
        loader: 'tsx',
      },
      bundle: true,
      platform: 'browser',
      format: 'iife',
      write: false,
      jsx: 'automatic',
      alias: { '@': process.cwd() },
      plugins: [plugin],
      define: { 'process.env.NODE_ENV': '"test"' },
    })
  ).outputFiles[0].text;
}

function placeHits(query) {
  const q = query.toLowerCase();
  if (q === 'miami') {
    return ['FL', 'OK', 'IN', 'KS', 'OH'].map((stateCode) => ({
      city: 'Miami',
      stateCode,
      stateSlug: stateCode.toLowerCase(),
      stateName: stateCode,
      label: `Miami, ${stateCode}`,
      countySlug: null,
      countyName: null,
      priority: 1,
      score: 100,
    }));
  }
  if (q === 'austin') {
    return [
      { city: 'Austin', stateCode: 'TX', stateSlug: 'texas', stateName: 'Texas', label: 'Austin, TX', countySlug: 'travis', countyName: 'Travis', priority: 1, score: 100 },
      { city: 'Austin', stateCode: 'MN', stateSlug: 'minnesota', stateName: 'Minnesota', label: 'Austin, MN', countySlug: 'mower', countyName: 'Mower', priority: 1, score: 100 },
    ];
  }
  if (q === 'boca raton') {
    return [{ city: 'Boca Raton', stateCode: 'FL', stateSlug: 'florida', stateName: 'Florida', label: 'Boca Raton, FL', countySlug: 'palm-beach', countyName: 'Palm Beach', priority: 1, score: 100 }];
  }
  return [];
}

async function withFixture(run) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
  const script = await bundle();
  const server = createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/fixture.js') {
      res.setHeader('Content-Type', 'text/javascript');
      res.end(script);
      return;
    }
    if (url.pathname === '/api/place-search') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ results: placeHits(url.searchParams.get('q') || '') }));
      return;
    }
    if (url.pathname === '/api/place-resolve') {
      const city = url.searchParams.get('city') || '';
      const state = url.searchParams.get('state') || '';
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        city,
        stateCode: state,
        stateSlug: state.toLowerCase(),
        stateName: state,
        label: `${city}, ${state}`,
        countySlug: null,
        countyName: null,
        moversHref: '/local-movers',
        zip: '00000',
      }));
      return;
    }
    if (url.pathname === '/api/home-route') {
      res.setHeader('Content-Type', 'application/json');
      const empty = url.searchParams.get('fromState') === 'ZZ';
      res.end(JSON.stringify({
        localAreaLabel: 'New Jersey',
        moversHref: '/local-movers/new-jersey',
        directoryHref: '/companies',
        calculatorHref: '/moving-calculator',
        drivingMiles: null,
        topMovers: empty ? [] : carriers,
        brokerMovers: empty ? [] : brokers,
        unconfirmedAuthorityCount: empty ? 0 : 2,
      }));
      return;
    }
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><div id="root"></div><script src="/fixture.js"></script>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || '/usr/bin/google-chrome',
  });
  try {
    await run({ browser, origin });
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
];

test('Chromium: unresolved places explain the missing city and state', async () => {
  await withFixture(async ({ browser, origin }) => {
    for (const viewport of VIEWPORTS) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();

      await page.goto(`${origin}/my-move?from=Hoboken&to=Miami`);
      await page.getByRole('button', { name: /Continue to shortlist/ }).waitFor();
      assert.equal(await page.getByRole('button', { name: /Continue to shortlist/ }).isDisabled(), true);
      await page.getByText('Pick a city and state to continue. Moving from still needs it.').waitFor();
      await page.getByText('Moving from still needs a city and state.').waitFor();
      await page.getByText('Moving to still needs a city and state.').waitFor();
      await page.getByRole('button', { name: 'Miami, FL' }).waitFor();
      await page.getByRole('button', { name: 'Miami, OK' }).waitFor();

      await page.goto(`${origin}/my-move?from=Austin&to=Florida`);
      await page.getByRole('button', { name: 'Austin, TX' }).waitFor();
      await page.getByRole('button', { name: 'Austin, MN' }).waitFor();
      assert.equal(await page.getByRole('button', { name: /Continue to shortlist/ }).isDisabled(), true);

      await page.goto(`${origin}/my-move?from=Nowheresville&to=Florida`);
      await page.getByText('could not be matched').waitFor();
      assert.equal(await page.getByRole('button', { name: /Continue to shortlist/ }).isDisabled(), true);

      await page.goto(`${origin}/my-move?from=New+Jersey&to=Florida`);
      await page.getByRole('button', { name: /Continue to shortlist/ }).waitFor();
      await page.waitForFunction(() => {
        const button = [...document.querySelectorAll('button')].find((node) =>
          /Continue to shortlist/.test(node.textContent || '')
        );
        return button && !button.disabled;
      });
      assert.equal(await page.getByRole('button', { name: /Continue to shortlist/ }).isDisabled(), false);

      await context.close();
    }
  });
});

async function assertNoEmptyRating(page, root) {
  const text = await root.innerText();
  assert.equal(/\b0\.0\b/.test(text), false, `found 0.0 in ${text.slice(0, 200)}`);
  assert.equal(await root.locator('svg').count(), 0);
}

test('Chromium: preview and shortlist hide stars and 0.0 when reviews are not reported', async () => {
  await withFixture(async ({ browser, origin }) => {
    for (const viewport of VIEWPORTS) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      await page.goto(`${origin}/my-move?from=New+Jersey&to=Florida`);
      await page.getByText('Preview movers near', { exact: false }).waitFor({ timeout: 15000 });
      const previewCards = page.locator('[data-preview-mover]');
      await previewCards.first().waitFor({ timeout: 15000 });
      assert.equal(await previewCards.count() > 0, true);
      assert.equal(await page.locator('[data-preview-mover="broker-1"]').count(), 0);
      assert.equal(await page.locator('[data-preview-mover="cherry-hill-broker"]').count(), 0);
      assert.equal(await page.getByText('Cherry Hill Broker Services').count(), 0);
      for (const card of await previewCards.all()) {
        await assertNoEmptyRating(page, card);
      }
      await page.getByRole('button', { name: /Continue to shortlist/ }).click();
      await page.getByText('Pick up to 3 movers').waitFor();
      const shortlistCards = page.locator('[data-shortlist-mover]');
      await shortlistCards.first().waitFor();
      for (const card of await shortlistCards.all()) {
        await assertNoEmptyRating(page, card);
      }
      assert.equal(await page.locator('[data-shortlist-mover="cherry-hill-broker"]').count(), 0);
      const brokerCards = page.locator('[data-shortlist-broker]');
      await page.locator('[data-shortlist-broker="cherry-hill-broker"]').waitFor();
      assert.match(await page.locator('[data-shortlist-broker="cherry-hill-broker"]').innerText(), /Broker/);
      if (await brokerCards.count()) {
        for (const card of await brokerCards.all()) {
          await assertNoEmptyRating(page, card);
        }
      }
      await context.close();
    }
  });
});

test('Chromium: shortlist pages, selects, unselects, hides empty ratings, and keeps a saved ineligible mover', async () => {
  await withFixture(async ({ browser, origin }) => {
    for (const viewport of VIEWPORTS) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      await page.addInitScript(() => {
        sessionStorage.setItem(
          'mth-my-move-plan-v1',
          JSON.stringify({
            step: 'route',
            fromPlace: {
              kind: 'city',
              label: 'New Jersey',
              city: '',
              stateCode: 'NJ',
              stateSlug: 'new-jersey',
              zip: null,
              moversHref: '/local-movers/new-jersey',
              countySlug: null,
              countyName: null,
            },
            toPlace: {
              kind: 'city',
              label: 'Florida',
              city: '',
              stateCode: 'FL',
              stateSlug: 'florida',
              zip: null,
              moversHref: '/local-movers/florida',
              countySlug: null,
              countyName: null,
            },
            drivingMiles: null,
            shortlist: [
              {
                slug: 'saved-ineligible',
                name: 'Saved Ineligible Movers',
                headquarters: 'TRENTON, NJ',
                overallRating: 0,
                reviewCount: 0,
                reputationScore: 0,
                isVerified: false,
                usdotNumber: '1',
                mcNumber: '2',
                shortDescription: '',
                services: ['Carrier'],
              },
            ],
            preset: null,
            inventory: [],
            quoteChecks: [],
            updatedAt: new Date().toISOString(),
          })
        );
      });

      await page.goto(`${origin}/my-move?from=New+Jersey&to=Florida`);
      await page.getByRole('button', { name: /Continue to shortlist/ }).click();
      await page.getByText('Carriers 1–10 of 12').waitFor();
      await page.getByText('Household mover authority confirmed on FMCSA SAFER, checked Dec 23, 2026').first().waitFor();
      assert.equal(
        await page.locator('[data-shortlist-mover="carrier-1"]').getByRole('link', { name: 'FMCSA SAFER' }).count(),
        1
      );
      await page.getByText('Not reported').first().waitFor();
      assert.equal(await page.locator('text=0.0').count(), 0);
      await page.locator('#my-move-plan').getByText('Saved Ineligible Movers').waitFor();
      await page.getByText('Household-goods authority is not confirmed for them from a reviewed FMCSA SAFER lookup.').waitFor();
      await page.getByText('Brokers', { exact: true }).waitFor();
      await page.getByText('Broker One').waitFor();

      await page.getByRole('checkbox', { name: /Carrier 01/ }).check();
      await page.getByRole('checkbox', { name: /Carrier 02/ }).check();
      assert.equal(await page.getByRole('checkbox', { name: /Carrier 01/ }).isChecked(), true);
      await page.getByRole('button', { name: 'Next carriers' }).click();
      await page.getByText('Carriers 11–12 of 12').waitFor();
      assert.equal(await page.getByRole('checkbox', { name: /Carrier 01/ }).count(), 0);
      await page.getByRole('button', { name: 'Previous carriers' }).click();
      await page.getByText('Carriers 1–10 of 12').waitFor();
      assert.equal(await page.getByRole('checkbox', { name: /Carrier 01/ }).isChecked(), true);

      await page.getByRole('checkbox', { name: /Carrier 03/ }).click();
      await page.getByText('Shortlist is full').waitFor();
      assert.equal(await page.getByRole('checkbox', { name: /Carrier 03/ }).isChecked(), false);
      await page.getByRole('checkbox', { name: /Carrier 01/ }).uncheck();
      assert.equal(await page.getByRole('checkbox', { name: /Carrier 01/ }).isChecked(), false);
      await page.getByRole('checkbox', { name: /Saved Ineligible Movers/ }).click();
      assert.equal(await page.locator('#my-move-plan').getByText('Saved Ineligible Movers').count(), 0);

      await context.close();
    }
  });
});
