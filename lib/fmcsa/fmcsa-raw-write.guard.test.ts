/**
 * Fails when any source file writes companies.fmcsa_raw outside the shared guarded writer
 * (lib/fmcsa/fmcsa-raw-write.mjs), whatever the variable is called. A new hit must either
 * go through guardedCompanyFmcsaUpdate / guardedSqlFmcsaRawUpdate, or be added to
 * NOT_AN_OVERWRITE below with a reason a reviewer can check.
 */
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { scanFileForFmcsaRawWrites } from './fmcsa-raw-write-scan';

const ROOT = join(__dirname, '..', '..');
const HELPER = 'lib/fmcsa/fmcsa-raw-write.mjs';

/** Reviewed sites that do not overwrite an existing companies.fmcsa_raw. */
const NOT_AN_OVERWRITE: Record<string, string> = {
  'lib/fmcsa/complaint-evidence.ts|fmcsa_raw: plan.raw':
    'builds the unchanged-hash patch; runner.ts moves fmcsa_raw into nextRaw for the guarded writer',
  'scripts/backfill-active-fmcsa-contact.mjs|fmcsa_raw: storedRaw ?? null':
    'planActiveContactRaw return value (nothing to replace); not a column patch',
  'scripts/backfill-active-fmcsa-contact.mjs|fmcsa_raw: plan.raw':
    'planActiveContactRaw return value; writeGuarded passes it as nextRaw to the guarded writer',
  'scripts/directory-corrections.ts|fmcsa_raw: rawPlan.raw':
    'buildJkMovingFmcsaUpdate return value; the caller moves fmcsa_raw into nextRaw for the guarded writer',
  'lib/move-ask/r1-fixtures.ts|fmcsa_raw: null': 'test fixture object',
  'lib/move-ask/r1-fixtures.ts|fmcsa_raw: activeAuthorityRecord(7777771)': 'test fixture object',
  'lib/move-ask/r1-fixtures.ts|fmcsa_raw: activeAuthorityRecord(7777772, true)': 'test fixture object',
  'lib/suggestions/apply-published-enrichment.ts|fmcsa_raw: false': 'copy-log boolean, not a column',
  'lib/suggestions/apply-published-enrichment.ts|log.copied.fmcsa_raw = writesFmcsa':
    'copy-log boolean, not a column',
  'lib/suggestions/approve.ts|fmcsa_raw: publishedFmcsaRaw':
    'INSERT of a new company via insertCompanyWithFallback; an existing company (23505) goes through applyPublishedEnrichment, which is guarded',
  'lib/suggestions/insert-company.ts|next.fmcsa_raw = next.fmcsa_raw as Json':
    'type cast inside the INSERT sanitizer; mth_publish_directory_company writes fmcsa_raw only on the row it just inserted',
  "lib/suggestions/submit-payload.ts|fmcsa_raw: toJsonbColumn(fmcsa?.fmcsaRaw ?? null, { label: 'fmcsa_raw', maxBytes: 80_000, })":
    'company_suggestions row, not public.companies',
  'lib/supabase/queries/companies.ts|fmcsa_raw: null': 'read-side mapping copy (mapCompanyRow), never written',
  'scripts/repair-company-enrichment.ts|fmcsa_raw: company.fmcsa_raw':
    'suggestion-shaped input to resolveApprovalEnrichment; the write goes through applyPublishedEnrichment',
  'scripts/restore-authorized-companies.ts|fmcsa_raw: snapshot.raw':
    'INSERT of a deleted company via insertCompanyWithFallback; an existing row is not updated',
  "scripts/generate-safer-hhg-backfill-sql.mjs|*": 'the backfill SQL generator itself (NOT APPLIED drafts)',
};

/** Writers that must use the shared helper. */
const GUARDED_WRITERS = [
  'lib/fmcsa/refresh/runner.ts',
  'lib/fmcsa/refresh/batch-runner.ts',
  'lib/fmcsa/refresh/single-company.ts',
  'lib/suggestions/apply-published-enrichment.ts',
  'scripts/directory-corrections.ts',
  'scripts/refresh-dot-3475743.ts',
  'scripts/enrich-container-and-auto-transport.ts',
  'scripts/reenrich-active-companies-full.ts',
  'scripts/backfill-active-fmcsa-contact.mjs',
  'scripts/repair-mismatched-fmcsa-raw.ts',
];

function sourceFiles(): string[] {
  return execSync('git ls-files -- app lib components scripts supabase/functions', { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter((f) => /\.(ts|tsx|js|mjs|cjs)$/.test(f))
    .filter((f) => !/\.test\.|\.d\.m?ts$|(^|\/)__tests__\//.test(f))
    .filter((f) => f !== HELPER);
}

/** `initialRow: { …, fmcsa_raw: … }` passed to a guarded writer is the read state, not a write. */
function guardReadKeys(file: string): Set<string> {
  const source = readFileSync(join(ROOT, file), 'utf8');
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const keys = new Set<string>();
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      /^guarded(CompanyFmcsaUpdate|SqlFmcsaRawUpdate)$/.test(node.expression.text)
    ) {
      const arg = node.arguments[0];
      if (arg && ts.isObjectLiteralExpression(arg)) {
        for (const prop of arg.properties) {
          if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name) && prop.name.text === 'initialRow') {
            const inner = prop.initializer;
            if (ts.isObjectLiteralExpression(inner)) {
              for (const p of inner.properties) {
                keys.add(p.getText(sf).replace(/\s+/g, ' ').trim());
              }
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return keys;
}

test('no source file overwrites companies.fmcsa_raw outside the shared guarded writer', () => {
  const offenders: string[] = [];
  const usedAllowlist = new Set<string>();
  for (const file of sourceFiles()) {
    const sites = scanFileForFmcsaRawWrites(ROOT, file);
    if (!sites.length) continue;
    const readKeys = guardReadKeys(file);
    for (const site of sites) {
      if (site.kind === 'object-key' && readKeys.has(site.text)) continue;
      const exact = `${file}|${site.text}`;
      const wildcard = `${file}|*`;
      if (NOT_AN_OVERWRITE[exact]) {
        usedAllowlist.add(exact);
        continue;
      }
      if (NOT_AN_OVERWRITE[wildcard]) {
        usedAllowlist.add(wildcard);
        continue;
      }
      offenders.push(`${file}:${site.line} [${site.kind}] ${site.text}`);
    }
  }
  assert.deepEqual(offenders, [], `fmcsa_raw written directly:\n${offenders.join('\n')}`);
  const stale = Object.keys(NOT_AN_OVERWRITE).filter((key) => !usedAllowlist.has(key));
  assert.deepEqual(stale, [], 'allowlist entries that no longer match anything');
});

test('profile city peers do not construct a companies.fmcsa_raw write', () => {
  assert.deepEqual(
    scanFileForFmcsaRawWrites(ROOT, 'components/company/profile-place-links.tsx'),
    []
  );
  assert.deepEqual(
    scanFileForFmcsaRawWrites(ROOT, 'components/company/profile-facts-copy.ts'),
    []
  );
});

test('every known fmcsa_raw writer imports the shared guarded writer', () => {
  for (const file of GUARDED_WRITERS) {
    const source = readFileSync(join(ROOT, file), 'utf8');
    assert.match(source, /from '(?:@\/|\.\.\/)lib\/fmcsa\/fmcsa-raw-write\.mjs'/, file);
    assert.match(source, /guarded(CompanyFmcsaUpdate|SqlFmcsaRawUpdate)\(/, file);
  }
});

test('the scanner catches direct writes under any variable name', () => {
  const dir = execSync('node -e "console.log(require(\'os\').tmpdir())"', { encoding: 'utf8' }).trim();
  const name = `fmcsa-raw-scan-${process.pid}.ts`;
  const body = [
    "const a = { fmcsa_raw: snap.raw };",
    "const b = { fmcsa_raw };",
    "const c = { ['fmcsa_raw']: x };",
    "patch.fmcsa_raw = carrier;",
    "row['fmcsa_raw'] = null;",
    "await client.query(`UPDATE public.companies SET fmcsa_raw = NULL WHERE id = $1`);",
    "const ok = row.fmcsa_raw === null;",
    "const sel = 'id, fmcsa_raw';",
  ].join('\n');
  require('node:fs').writeFileSync(join(dir, name), body);
  const sites = scanFileForFmcsaRawWrites(dir, name);
  require('node:fs').unlinkSync(join(dir, name));
  assert.deepEqual(
    sites.map((s) => s.kind),
    ['object-key', 'object-key', 'object-key', 'assignment', 'assignment', 'sql-text']
  );
});
