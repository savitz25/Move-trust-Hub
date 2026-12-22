import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const MY_MOVE_FILES = [
  'components/my-move-plan/my-move-plan-wizard.tsx',
  'components/my-move-plan/report-ready-step.tsx',
  'components/my-move-plan/my-move-reports.tsx',
  'components/save-my-move/move-hq/move-hq-hero.tsx',
];

const FORBIDDEN = [
  'quote brief every shortlisted mover receives',
  'Every shortlisted carrier gets that same brief',
  '1–2 business days',
  'Your information goes only to these movers',
];

test('My Move surfaces carry none of the forbidden B11 sentences', () => {
  for (const file of MY_MOVE_FILES) {
    const source = read(file);
    for (const phrase of FORBIDDEN) {
      assert.ok(!source.includes(phrase), `${file} still contains "${phrase}"`);
    }
  }
});

test('My Move surfaces show no score-style readiness meter', () => {
  for (const file of MY_MOVE_FILES) {
    const source = read(file);
    assert.ok(!/\/100\b/.test(source), `${file} still renders a /100 meter`);
    assert.ok(!source.includes('<ProgressRing'), `${file} still renders a readiness ring`);
  }
});

test('homepage four doors are the B11 set', () => {
  const doors = read('components/home/home-front-doors.tsx');
  const pairs: Array<[string, string]> = [
    ['Research movers', '/companies'],
    ['Verify a USDOT', '/verify-dot'],
    ['Quote Check', '/tools/move-quote-check'],
    ['Move Plan', '/my-move'],
  ];
  for (const [title, href] of pairs) {
    assert.match(doors, new RegExp(`title: '${title}',[\\s\\S]*?href: '${href.replace(/\//g, '\\/')}'`));
  }
  assert.equal((doors.match(/title: '/g) ?? []).length, 4);
});
