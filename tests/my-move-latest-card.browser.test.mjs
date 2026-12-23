// node --test tests/my-move-latest-card.browser.test.mjs
// Requires playwright (or PLAYWRIGHT_MODULE_PATH) and Chromium
// (or CHROMIUM_EXECUTABLE_PATH). Renders the connected /my-move workspace
// with the Latest plan card and proves the card tracks shortlist and
// inventory changes without a reload, and that plan events stay bounded.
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
  'next/navigation': `export const useRouter = () => ({ push() {}, replace() {}, refresh() {} }); export const usePathname = () => location.pathname;`,
  '@/components/save-my-move/save-my-move-provider': `export const useSaveMyMove = () => ({ user: null, loading: false, savedMoverSlugs: new Set(), isMoverSaved: () => false, markMoverSaved: () => {}, markMoverUnsaved: () => {}, openSaveModal: () => {}, requireAuth: () => false });`,
  '@/lib/supabase/client': `export const createBrowserSupabaseClient = () => null;`,
  '@/actions/move-plans': `
    export const archiveCloudMovePlanAction = async () => ({});
    export const deleteCloudMovePlanAction = async () => ({});
    export const listCloudMovePlansAction = async () => ({ plans: [] });
    export const upsertCloudMovePlanAction = async () => ({ success: false });
  `,
  sonner: `export const toast = { success() {}, error() {}, message() {} };`,
};

const plugin = {
  name: 'my-move-latest-card',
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

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
];

test('Latest card listener re-reads the library and does not write', () => {
  const source = readFileSync(
    new URL('../components/my-move-plan/my-move-reports.tsx', import.meta.url),
    'utf8'
  );
  const start = source.indexOf('window.addEventListener(MY_MOVE_PLAN_EVENT');
  assert.notEqual(start, -1, 'Latest card listens for the plan-changed event');
  const effectStart = source.lastIndexOf('useEffect(() => {', start);
  const effectEnd = source.indexOf('}, [showArchived]);', start);
  assert.notEqual(effectStart, -1);
  assert.notEqual(effectEnd, -1);
  const listener = source.slice(effectStart, effectEnd);
  assert.match(listener, /listLocalPlans\(\{ includeArchived: showArchived \}\)/);
  assert.equal(listener.includes('refresh('), false);
  assert.equal(listener.includes('snapshotSessionPlanToLibrary'), false);
  assert.match(listener, /removeEventListener\(MY_MOVE_PLAN_EVENT/);
});

async function withFixture(run) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
  const script = await bundle(`
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { ConnectedMoveWorkspace } from './components/my-move-plan/connected-workspace';
    import { MyMoveReports } from './components/my-move-plan/my-move-reports';
    const params = new URLSearchParams(location.search);
    createRoot(document.getElementById('root')).render(
      <>
        <ConnectedMoveWorkspace initialFrom={params.get('from') || ''} initialTo={params.get('to') || ''} />
        <MyMoveReports compact />
      </>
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

async function readCard(page) {
  const card = page.locator('section[aria-labelledby="move-plans-heading"]');
  await card.waitFor({ timeout: 10000 });
  const text = await card.innerText();
  const shortlist = text.match(/\d\/3 movers/)?.[0] || '';
  return { text, shortlist };
}

async function readTop(page) {
  return {
    shortlist: (await page.locator('[data-progress-shortlist]').innerText()).trim(),
    inventory: (await page.locator('[data-progress-inventory]').innerText()).trim(),
  };
}

async function readLibrary(page) {
  return page.evaluate(() => {
    const session = JSON.parse(sessionStorage.getItem('mth-my-move-plan-v1') || 'null');
    const library = JSON.parse(localStorage.getItem('mth-my-move-plans-library-v1') || '[]');
    const activeId = localStorage.getItem('mth-my-move-plan-active-id');
    const record = library.find((item) => item.id === activeId) || library[0] || null;
    return {
      sessionShortlist: session?.shortlist?.map((item) => item.slug) || [],
      sessionItems: (session?.inventory || []).reduce((sum, item) => sum + (item.quantity || 0), 0),
      libraryShortlist: record?.plan?.shortlist?.map((item) => item.slug) || [],
      libraryItems: (record?.plan?.inventory || []).reduce((sum, item) => sum + (item.quantity || 0), 0),
    };
  });
}

async function settleEvents(page) {
  await page.evaluate(() => {
    window.__planEvents = 0;
    if (!window.__planListener) {
      window.__planListener = true;
      window.addEventListener('mth-my-move-plan', () => {
        window.__planEvents += 1;
      });
    }
  });
  await page.waitForTimeout(1200);
  return page.evaluate(() => window.__planEvents);
}

test('Chromium: Latest card matches shortlist and inventory without a reload', { timeout: 90000 }, async () => {
  await withFixture(async ({ browser, origin }) => {
    for (const viewport of VIEWPORTS) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const errors = collectErrors(page);
      await page.addInitScript(() => {
        window.__planEvents = 0;
        window.addEventListener('mth-my-move-plan', () => {
          window.__planEvents += 1;
        });
      });
      await page.goto(`${origin}/my-move?from=New+Jersey&to=Florida`);
      await page.getByText('Preview movers near', { exact: false }).waitFor({ timeout: 10000 });
      await page.waitForFunction(() => {
        const library = JSON.parse(localStorage.getItem('mth-my-move-plans-library-v1') || '[]');
        return library.length > 0;
      });
      // Reopen so the Latest card mounts with the saved plan, then change the plan without another reload.
      await page.reload();
      await page.getByText('Preview movers near', { exact: false }).waitFor({ timeout: 10000 });
      await page.locator('section[aria-labelledby="move-plans-heading"]').getByText('0/3 movers').waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: /Continue to shortlist/ }).click();
      await page.locator(`[data-shortlist-mover="${mover.slug}"]`).waitFor({ timeout: 10000 });

      const assertMatch = async (label, expectedCount, expectedName) => {
        await page.locator('[data-progress-shortlist]').filter({ hasText: new RegExp(`^${expectedCount}$`) }).waitFor({ timeout: 10000 });
        await page.waitForTimeout(400);
        const top = await readTop(page);
        const card = await readCard(page);
        const stored = await readLibrary(page);
        assert.equal(String(top.shortlist), String(expectedCount), `${viewport.name} ${label} top shortlist`);
        assert.equal(
          card.shortlist,
          `${expectedCount}/3 movers`,
          `${viewport.name} ${label} card stayed at ${card.shortlist || 'no shortlist count'} while the top shows ${top.shortlist}\n${card.text}`
        );
        if (expectedName) {
          assert.match(card.text, new RegExp(expectedName), `${viewport.name} ${label} card name`);
        } else {
          assert.match(card.text, /No movers shortlisted/, `${viewport.name} ${label} empty card`);
        }
        assert.deepEqual(stored.sessionShortlist, stored.libraryShortlist, `${viewport.name} ${label} library shortlist`);
        assert.equal(stored.sessionShortlist.length, expectedCount, `${viewport.name} ${label} stored shortlist`);
        const idle = await settleEvents(page);
        assert.equal(idle, 0, `${viewport.name} ${label} dispatched ${idle} plan events after settling`);
        assert.equal(
          errors.some((text) => /Minified React error #185|#185/.test(text)),
          false,
          errors.join('\n')
        );
      };

      await page.locator(`[data-shortlist-mover="${mover.slug}"]`).click();
      await assertMatch('select', 1, mover.name);

      await page.locator(`[data-shortlist-mover="${mover.slug}"]`).click();
      await assertMatch('unselect', 0, null);

      await page.locator(`[data-shortlist-mover="${mover.slug}"]`).click();
      await assertMatch('reselect', 1, mover.name);

      await page.getByRole('button', { name: /Continue to inventory/ }).click();
      await page.getByRole('button', { name: /Studio/ }).click();
      await page.getByText(/cu ft/).first().waitFor({ timeout: 10000 });
      await page.locator('[data-progress-inventory]').filter({ hasText: /Done/ }).waitFor({ timeout: 10000 });
      await page.waitForTimeout(400);
      const afterStudio = await readLibrary(page);
      assert.ok(afterStudio.sessionItems > 0, `${viewport.name} studio inventory saved`);
      assert.equal(afterStudio.libraryItems, afterStudio.sessionItems, `${viewport.name} library inventory after studio`);
      const studioTop = await readTop(page);
      const studioCard = await readCard(page);
      assert.match(studioTop.inventory, /Done/, `${viewport.name} top inventory after studio`);
      assert.match(studioCard.text, new RegExp(`${afterStudio.sessionItems} items`), `${viewport.name} card inventory after studio\n${studioCard.text}`);
      assert.equal((await settleEvents(page)), 0, `${viewport.name} studio events settled`);

      const firstItem = page.locator('button[aria-label^="Increase "]').first();
      await firstItem.waitFor({ timeout: 10000 });
      const itemName = (await firstItem.getAttribute('aria-label')).replace(/^Increase /, '');
      await firstItem.click();
      await page.waitForFunction((previous) => {
        const session = JSON.parse(sessionStorage.getItem('mth-my-move-plan-v1') || 'null');
        const items = (session?.inventory || []).reduce((sum, item) => sum + (item.quantity || 0), 0);
        return items === previous + 1;
      }, afterStudio.sessionItems);
      await page.waitForTimeout(400);
      const afterIncrease = await readLibrary(page);
      assert.equal(afterIncrease.sessionItems, afterStudio.sessionItems + 1, `${viewport.name} inventory increased`);
      assert.equal(afterIncrease.libraryItems, afterIncrease.sessionItems, `${viewport.name} library inventory after increase`);
      const increasedTop = await readTop(page);
      const increasedCard = await readCard(page);
      assert.match(increasedTop.inventory, new RegExp(`${afterIncrease.sessionItems} items?`), `${viewport.name} top inventory after increase`);
      assert.match(increasedCard.text, new RegExp(`${afterIncrease.sessionItems} items`), `${viewport.name} card inventory after increase\n${increasedCard.text}`);
      assert.ok(itemName.length > 0);
      assert.equal((await settleEvents(page)), 0, `${viewport.name} inventory events settled`);
      assert.equal(
        errors.some((text) => /Minified React error #185|#185/.test(text)),
        false,
        errors.join('\n')
      );
      await context.close();
    }
  });
});
