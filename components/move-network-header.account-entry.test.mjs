import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const dir = dirname(fileURLToPath(import.meta.url));
const header = readFileSync(join(dir, 'move-network-header.tsx'), 'utf8');
const model = readFileSync(join(dir, '../lib/save-my-move/account-header.ts'), 'utf8');

test('header account chip is on desktop, mobile, and the drawer', () => {
  assert.equal(header.includes('useMyTrustHubHref'), false);
  assert.equal(header.includes('MyTrustHubAccountLink'), false);
  for (const variant of ['full', 'mobile', 'drawer']) {
    assert.match(header, new RegExp(`<AccountHeaderChip model=\\{account\\} variant="${variant}"`));
  }
  assert.match(header, /variant="drawer" onNavigate=\{\(\) => setOpen\(false\)\}/);
});

test('My Move stays a separate workspace and signed-out is distinguishable', () => {
  assert.match(header, /<MyMoveNavLink variant="desktop"/);
  assert.match(header, /<MyMoveNavLink variant="mobile-header"/);
  assert.equal((header.match(/href="\/my-move"/g) || []).length, 1);
  assert.match(header, /function onKey\(e: KeyboardEvent\)/);
  assert.match(header, /e\.key === 'Escape'\) setOpen\(false\)/);
  assert.doesNotMatch(header, /Email me a sign-in link|google|facebook/i);
  assert.match(model, /label: "Sign in"/);
  assert.match(model, /label: "My Hub"/);
  assert.match(model, /https:\/\/www\.asktrusthub\.com\/my\/sign-in/);
  assert.match(model, /https:\/\/www\.asktrusthub\.com\/my"/);
});
