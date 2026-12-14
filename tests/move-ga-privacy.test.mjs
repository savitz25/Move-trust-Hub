import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const trees = ['app', 'components', 'lib'];
const textExt = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx']);

function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next') continue;
    const path = join(dir, name);
    const info = statSync(path);
    if (info.isDirectory()) walk(path, out);
    else if (textExt.has(name.slice(name.lastIndexOf('.')))) out.push(path);
  }
  return out;
}

test('no app, components, or lib file sends save_my_move_mover', () => {
  const hits = [];
  for (const tree of trees) {
    for (const file of walk(join(root, tree), [])) {
      const text = readFileSync(file, 'utf8');
      if (text.includes('save_my_move_mover')) hits.push(file);
    }
  }
  assert.deepEqual(hits, []);
});

test('Move does not initialize or transmit Google Analytics', () => {
  const loader = readFileSync(join(root, 'components/analytics/google-analytics.tsx'), 'utf8');
  const injectAt = loader.indexOf('function injectGa4');
  const guardAt = loader.indexOf("if (hub === 'move') return;", injectAt);
  const scriptAt = loader.indexOf('GTAG_SCRIPT_ORIGIN', injectAt);
  assert.ok(guardAt !== -1 && scriptAt !== -1 && guardAt < scriptAt);
  assert.match(loader, /if \(hub === 'move' \|\| !isGaConfigured\(measurementId\) \|\| !ready\)/);

  const deferred = readFileSync(join(root, 'components/performance/deferred-gtag.tsx'), 'utf8');
  const deferredGuard = deferred.indexOf("hub === 'move') return;");
  const deferredScript = deferred.indexOf('/gtag/js');
  assert.ok(deferredGuard !== -1 && deferredScript !== -1 && deferredGuard < deferredScript);
  assert.match(deferred, /resolveGaMeasurementIdForHost\(host\)\.hub === 'move'/);
});

test('Vercel Analytics and Speed Insights are not mounted', () => {
  const analyticsHits = [];
  const speedHits = [];
  for (const tree of trees) {
    for (const file of walk(join(root, tree), [])) {
      const text = readFileSync(file, 'utf8');
      const base = file.split(/[/\\]/).pop();
      if (text.includes('DeferredAnalytics') && base !== 'deferred-analytics.tsx') {
        analyticsHits.push(file);
      }
      if (
        text.includes('DeferredSpeedInsights') &&
        base !== 'deferred-analytics.tsx' &&
        base !== 'deferred-speed-insights.tsx'
      ) {
        speedHits.push(file);
      }
    }
  }
  assert.deepEqual(analyticsHits, []);
  assert.deepEqual(speedHits, []);
});
