// node --test tests/my-move-profile-href.browser.test.mjs
// Requires playwright (or PLAYWRIGHT_MODULE_PATH) and Chromium
// (or CHROMIUM_EXECUTABLE_PATH). Renders the connected /my-move workspace
// and proves preview/report profile links do not save the plan until click.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('tsx'))('esbuild');

const mover = {
  slug: 'preview-mover-nj',
  name: 'Preview Mover NJ',
  headquarters: 'Newark, NJ',
  overallRating: 4.5,
  reviewCount: 12,
  reputationScore: 80,
  isVerified: true,
  usdotNumber: '123456',
  mcNumber: '654321',
  shortDescription: 'Interstate household goods',
  services: ['Household goods'],
  coverageTier: 'state',
};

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

async function bundle(contents) {
  return (
    await build({
      stdin: { contents, resolveDir: process.cwd(), loader: 'tsx' },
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

function extractCallback(source, name) {
  const start = source.indexOf(`const ${name} = useCallback`);
  assert.notEqual(start, -1, `${name} is defined`);
  const end = source.indexOf(';', start);
  assert.notEqual(end, -1, `${name} ends`);
  return source.slice(start, end);
}

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
];
const ROUTES = [
  { from: 'NJ', to: 'FL', query: 'from=NJ&to=FL' },
  { from: 'New Jersey', to: 'Florida', query: 'from=New+Jersey&to=Florida' },
];

test('profileHref is pure and profile clicks persist the plan and return path', () => {
  const wizard = readFileSync(new URL('../components/my-move-plan/my-move-plan-wizard.tsx', import.meta.url), 'utf8');
  const report = readFileSync(new URL('../components/my-move-plan/report-ready-step.tsx', import.meta.url), 'utf8');
  const back = readFileSync(new URL('../lib/directory/profile-back-link.ts', import.meta.url), 'utf8');
  const profileHref = extractCallback(wizard, 'profileHref');
  assert.equal(profileHref.includes('saveMyMovePlan'), false);
  assert.equal(profileHref.includes('storeCompanyReturnPath'), false);
  assert.match(profileHref, /buildCompanyProfileHref\(slug\)/);
  assert.match(wizard, /href=\{profileHref\(m\.slug\)\}\s*onClick=\{\(\) => persistPlanAndReturnPath\(\)\}/);
  assert.match(wizard, /onPersistPlan=\{persistPlanAndReturnPath\}/);
  assert.match(wizard, /profileReturnPath=\{returnPath\}/);
  const reportHrefs = [...report.matchAll(/profileHref\(m\.slug\)/g)];
  assert.equal(reportHrefs.length, 2);
  assert.equal([...report.matchAll(/storeCompanyReturnPath\(profileReturnPath\)/g)].length, 2);
  assert.equal([...report.matchAll(/onPersistPlan\(\)/g)].length >= 2, true);
  assert.match(back, /pathOnly === '\/my-move'/);
});

async function withFixture(run) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
  const script = await bundle(`
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { ConnectedMoveWorkspace } from './components/my-move-plan/connected-workspace';
    const params = new URLSearchParams(location.search);
    createRoot(document.getElementById('root')).render(
      <ConnectedMoveWorkspace initialFrom={params.get('from') || ''} initialTo={params.get('to') || ''} />
    );
  `);

  const server = createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/fixture.js') {
      res.setHeader('Content-Type', 'text/javascript');
      res.end(script);
      return;
    }
    if (url.pathname === '/api/home-route') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        localAreaLabel: 'New Jersey',
        moversHref: '/local-movers/new-jersey',
        directoryHref: '/companies',
        calculatorHref: '/moving-calculator',
        drivingMiles: null,
        topMovers: [mover],
      }));
      return;
    }
    if (url.pathname.startsWith('/companies/')) {
      res.setHeader('Content-Type', 'text/html');
      res.end(`<!doctype html>
        <a id="profile-back" href="/companies">Back</a>
        <p>Company profile</p>
        <script>
          const stored = sessionStorage.getItem('mth:company-profile-return');
          if (stored) document.getElementById('profile-back').setAttribute('href', stored);
        </script>`);
      return;
    }
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><div id="root"></div><script src="/fixture.js"></script>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  });
  try {
    await run({ browser, origin });
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function countIdleEvents(page) {
  await page.evaluate(() => {
    window.__planEvents = 0;
    window.addEventListener('mth-my-move-plan', () => {
      window.__planEvents += 1;
    });
  });
  await page.waitForTimeout(1500);
  return page.evaluate(() => window.__planEvents);
}

function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/cannot be a descendant|cannot contain a nested/.test(msg.text())) {
      errors.push(msg.text());
    }
  });
  return errors;
}

function readPlan(page) {
  return page.evaluate(() => JSON.parse(sessionStorage.getItem('mth-my-move-plan-v1') || 'null'));
}

test('Chromium: preview and report profile links stay idle, persist on click, and Back restores the plan', async () => {
  await withFixture(async ({ browser, origin }) => {
    for (const viewport of VIEWPORTS) {
      for (const route of ROUTES) {
        const context = await browser.newContext({ viewport });
        const page = await context.newPage();
        const errors = collectErrors(page);
        await page.goto(`${origin}/my-move?${route.query}`);
        await page.getByText('Preview movers near', { exact: false }).waitFor({ timeout: 10000 });
        const previewLink = page.getByRole('link', { name: /Preview Mover NJ/ });
        await previewLink.waitFor({ timeout: 10000 });

        const previewEvents = await countIdleEvents(page);
        assert.equal(previewEvents, 0, `${viewport.name} ${route.query} preview dispatched ${previewEvents} plan events`);

        await previewLink.click();
        await page.getByText('Company profile').waitFor({ timeout: 10000 });
        assert.equal(await page.locator('#profile-back').getAttribute('href'), '/my-move');
        const previewPlan = await readPlan(page);
        assert.equal(previewPlan?.fromPlace?.stateCode, 'NJ');
        assert.equal(previewPlan?.toPlace?.stateCode, 'FL');
        assert.equal(previewPlan?.step, 'route');
        await page.locator('#profile-back').click();
        await page.getByText('Preview movers near', { exact: false }).waitFor({ timeout: 10000 });
        const restoredPreview = await readPlan(page);
        assert.equal(restoredPreview?.fromPlace?.stateCode, 'NJ');
        assert.equal(restoredPreview?.toPlace?.stateCode, 'FL');
        assert.equal(restoredPreview?.step, 'route');

        await page.getByRole('button', { name: /Continue to shortlist/ }).click();
        await page.getByRole('checkbox', { name: /Preview Mover NJ/ }).click();
        await page.getByRole('button', { name: /Continue to inventory/ }).click();
        await page.getByRole('button', { name: /Studio/ }).click();
        await page.getByRole('button', { name: /See my move report/ }).click();
        await page.getByText('Your move report is ready', { exact: false }).waitFor({ timeout: 10000 });

        const reportEvents = await countIdleEvents(page);
        assert.equal(reportEvents, 0, `${viewport.name} ${route.query} report dispatched ${reportEvents} plan events`);

        await page.getByRole('button', { name: /More actions for Preview Mover NJ/ }).click();
        await page.getByRole('link', { name: /View profile/ }).click();
        await page.getByText('Company profile').waitFor({ timeout: 10000 });
        assert.equal(await page.locator('#profile-back').getAttribute('href'), '/my-move');
        const reportPlan = await readPlan(page);
        assert.equal(reportPlan?.step, 'report');
        assert.equal(reportPlan?.shortlist?.[0]?.slug, mover.slug);
        assert.equal(reportPlan?.fromPlace?.stateCode, 'NJ');
        await page.locator('#profile-back').click();
        await page.getByText('Your move report is ready', { exact: false }).waitFor({ timeout: 10000 });
        const restoredReport = await readPlan(page);
        assert.equal(restoredReport?.step, 'report');
        assert.equal(restoredReport?.shortlist?.[0]?.slug, mover.slug);
        assert.equal(errors.some((text) => /Minified React error #185|#185/.test(text)), false, errors.join('\n'));
        await context.close();
      }
    }
  });
});
