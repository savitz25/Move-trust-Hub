#!/usr/bin/env node
/**
 * Step 2, Nationwide SAFER HHG backfill: SQL draft generator. NOT APPLIED.
 *
 * Reads the Dec 23 2026 SAFER HHG audit results.csv, checks its SHA-256 and shape,
 * and writes three drafts. None is ever run by this script.
 *   supabase/drafts/mth-safer-hhg-backfill-20261223-NOT-APPLIED.sql
 *   supabase/drafts/ROLLBACK-mth-safer-hhg-backfill-20261223-NOT-APPLIED.sql
 *   supabase/drafts/READONLY-COUNT-mth-safer-hhg-backfill-20261223.sql
 *
 * Output is deterministic: rows are sorted by numeric USDOT, there are no
 * timestamps, and lines end in LF. The same input always gives the same bytes.
 * The script never connects to a database.
 *
 * Usage:
 *   node scripts/generate-safer-hhg-backfill-sql.mjs <path-to-results.csv> [--check] [--expected-matches=N]
 * With --check it writes nothing and exits 1 when the committed drafts differ.
 * --expected-matches=N pins how many PUBLISHABLE companies the apply must match. Without
 * it the apply refuses to run: take N from the read-only count query first.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SOURCE_SHA256 = 'f536c55911c662a034ad7f5c97605d8d390f033e29155f1c11131eb02cb766d9';
export const EXPECTED_ROWS = 4601;
export const CATEGORIES = [
  'authorized_hhg_mover',
  'general_freight_only',
  'broker_hhg_only',
  'not_authorized_or_oos',
  'hhg_freight_forwarder',
  'unknown_inactive_record',
  'unclassified',
];
/** Audit fields copied verbatim from results.csv (an empty cell becomes SQL NULL). */
export const AUDIT_FIELDS = [
  'category',
  'hhg_carrier',
  'hhg_broker',
  'hhg_forwarder',
  'usdot_status',
  'oos_date',
  'safer_data_as_of',
  'looked_up_at',
];

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const APPLY_PATH = join(ROOT, 'supabase/drafts/mth-safer-hhg-backfill-20261223-NOT-APPLIED.sql');
export const ROLLBACK_PATH = join(
  ROOT,
  'supabase/drafts/ROLLBACK-mth-safer-hhg-backfill-20261223-NOT-APPLIED.sql'
);
export const COUNT_PATH = join(ROOT, 'supabase/drafts/READONLY-COUNT-mth-safer-hhg-backfill-20261223.sql');
export const AUDIT_KEY = '_safer_hhg_audit';
/** Normalized companies.usdot_number, as the join uses it. */
const NORMALIZED_USDOT = "ltrim(regexp_replace(coalesce(c.usdot_number, ''), '\\D', '', 'g'), '0')";

/** RFC 4180 CSV: quoted fields, doubled quotes, CRLF or LF line ends. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (quoted) throw new Error('CSV ends inside a quoted field');
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function sqlLiteral(value) {
  if (value === '') return 'NULL';
  return `'${value.replace(/'/g, "''")}'`;
}

/** Validates the CSV and returns audit rows sorted by numeric USDOT. */
export function loadAuditRows(buffer) {
  const sha = createHash('sha256').update(buffer).digest('hex');
  if (sha !== SOURCE_SHA256) {
    throw new Error(`results.csv SHA-256 ${sha} does not match ${SOURCE_SHA256}. Stopping.`);
  }
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const [header, ...body] = parseCsv(text).filter((r) => !(r.length === 1 && r[0] === ''));
  for (const name of ['usdot', ...AUDIT_FIELDS]) {
    if (!header.includes(name)) throw new Error(`results.csv is missing column ${name}`);
  }
  const index = Object.fromEntries(header.map((name, i) => [name, i]));
  const seen = new Set();
  const rows = body.map((cells, n) => {
    if (cells.length !== header.length) {
      throw new Error(`row ${n + 2}: ${cells.length} cells, header has ${header.length}`);
    }
    const usdot = cells[index.usdot].trim();
    if (!/^[1-9]\d*$/.test(usdot)) throw new Error(`row ${n + 2}: USDOT ${JSON.stringify(usdot)} is not normalized`);
    if (seen.has(usdot)) throw new Error(`row ${n + 2}: duplicate USDOT ${usdot}`);
    seen.add(usdot);
    const audit = Object.fromEntries(AUDIT_FIELDS.map((f) => [f, cells[index[f]]]));
    if (!CATEGORIES.includes(audit.category)) {
      throw new Error(`row ${n + 2}: unknown category ${JSON.stringify(audit.category)}`);
    }
    return { usdot, ...audit };
  });
  if (rows.length !== EXPECTED_ROWS) throw new Error(`expected ${EXPECTED_ROWS} rows, got ${rows.length}`);
  rows.sort((a, b) => Number(a.usdot) - Number(b.usdot));
  return rows;
}

const NOT_APPLIED_HEADER = [
  '-- NOT APPLIED.',
  '-- Do not move this file into supabase/migrations.',
  '-- Do not run it without a separate written authorization naming this file and its SHA-256.',
  '--',
];

function categoryCounts(rows) {
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  for (const r of rows) counts[r.category]++;
  return counts;
}

/**
 * Apply draft. One transaction:
 * 1. Loads the audit rows into a temporary table (dropped at COMMIT; no schema change).
 *    Each audit records the USDOT it was matched on and this CSV's SHA-256.
 * 2. Locks the PUBLISHABLE companies it matches. Rows whose fmcsa_raw is a non-object
 *    JSON value are never matched.
 * 3. Stops (whole transaction rolled back) when expected_matches is unset or differs from
 *    the matched count, or when any matched row already holds an audit that differs from
 *    the incoming one.
 * 4. Writes only rows with no audit yet, so a repeated identical apply writes nothing and
 *    leaves updated_at alone. raw_was_null records a NULL fmcsa_raw for the rollback.
 * 5. Stops when the number of rows written is not matched minus already identical.
 */
export function renderApplySql(rows, options = {}) {
  const expected = options.expectedMatches ?? null;
  if (expected !== null && !(Number.isInteger(expected) && expected >= 0)) {
    throw new Error(`expected matches must be a whole number, got ${expected}`);
  }
  const counts = categoryCounts(rows);
  const values = rows.map(
    (r) => `    (${[r.usdot, ...AUDIT_FIELDS.map((f) => r[f])].map(sqlLiteral).join(', ')})`
  );
  const auditObject = [
    "jsonb_build_object(",
    ...AUDIT_FIELDS.map((f) => `    '${f}', v.${f}::text,`),
    "    'usdot', v.usdot::text,",
    `    'source_sha256', '${SOURCE_SHA256}'`,
    '  )',
  ];
  const matchedRows = [
    'FROM public.companies AS c',
    '    JOIN safer_hhg_audit_src_20261223 AS s',
    `      ON ${NORMALIZED_USDOT} = s.usdot`,
    "   WHERE c.publication_state = 'PUBLISHABLE'",
    "     AND (c.fmcsa_raw IS NULL OR jsonb_typeof(c.fmcsa_raw) = 'object')",
  ];
  const indent = (lines, pad) => lines.map((l) => pad + l);
  return [
    ...NOT_APPLIED_HEADER,
    '-- Step 2, Nationwide SAFER HHG backfill (Dec 23 2026 SAFER audit).',
    '-- Generated by scripts/generate-safer-hhg-backfill-sql.mjs. Do not edit by hand.',
    `-- Source: results.csv, SHA-256 ${SOURCE_SHA256}`,
    `-- Rows: ${rows.length} (${rows.length} unique USDOTs).`,
    ...CATEGORIES.map((c) => `--   ${c}: ${counts[c]}`),
    '--',
    `-- Expected PUBLISHABLE matches: ${expected === null ? 'NOT SET. This draft refuses to run until it is regenerated with --expected-matches=N, N taken from READONLY-COUNT-mth-safer-hhg-backfill-20261223.sql.' : expected}`,
    '--',
    `-- Writes one additive top-level key, fmcsa_raw.${AUDIT_KEY}, on companies whose`,
    "-- publication_state is 'PUBLISHABLE' and whose normalized usdot_number (digits only,",
    '-- leading zeros removed) equals a source USDOT. Rows whose fmcsa_raw is a non-object',
    '-- JSON value are skipped. Every other fmcsa_raw key is kept.',
    '-- The audit records category, hhg_carrier/broker/forwarder, usdot_status, oos_date,',
    '-- safer_data_as_of, looked_up_at, the matched usdot, source_sha256, and raw_was_null.',
    '-- Stops, writing nothing, if the matched count differs from the expected count, if a',
    '-- matched row already holds a different audit, or if the written count is off.',
    '-- A repeated identical apply writes nothing (updated_at unchanged).',
    '-- Uses a temporary table that is dropped at COMMIT. No RLS, policy, grant, column,',
    '-- trigger, or other table change.',
    '-- updated_at: the companies_updated_at trigger sets it on every row this writes. The',
    '-- rollback cannot restore those values without a schema change.',
    '-- Rollback: ROLLBACK-mth-safer-hhg-backfill-20261223-NOT-APPLIED.sql',
    '',
    'BEGIN;',
    '',
    'CREATE TEMP TABLE safer_hhg_audit_src_20261223 (',
    '  usdot text PRIMARY KEY,',
    '  audit jsonb NOT NULL',
    ') ON COMMIT DROP;',
    '',
    'INSERT INTO safer_hhg_audit_src_20261223 (usdot, audit)',
    `SELECT v.usdot, ${auditObject.join('\n')}`,
    'FROM (',
    '  VALUES',
    values.join(',\n'),
    `) AS v (usdot, ${AUDIT_FIELDS.join(', ')});`,
    '',
    'DO $apply$',
    'DECLARE',
    `  expected_matches constant integer := ${expected === null ? 'NULL' : expected};`,
    '  matched integer;',
    '  identical integer;',
    '  conflicting integer;',
    '  conflict_sample text;',
    '  to_write integer;',
    '  written integer;',
    'BEGIN',
    '  PERFORM 1',
    ...indent(matchedRows, '  '),
    '     FOR UPDATE OF c;',
    '',
    '  SELECT count(*),',
    `         count(*) FILTER (WHERE c.fmcsa_raw ? '${AUDIT_KEY}' AND (c.fmcsa_raw -> '${AUDIT_KEY}') - 'raw_was_null' = s.audit),`,
    `         count(*) FILTER (WHERE c.fmcsa_raw ? '${AUDIT_KEY}' AND (c.fmcsa_raw -> '${AUDIT_KEY}') - 'raw_was_null' IS DISTINCT FROM s.audit),`,
    `         string_agg(c.id::text, ', ') FILTER (WHERE c.fmcsa_raw ? '${AUDIT_KEY}' AND (c.fmcsa_raw -> '${AUDIT_KEY}') - 'raw_was_null' IS DISTINCT FROM s.audit)`,
    '    INTO matched, identical, conflicting, conflict_sample',
    ...indent(matchedRows, '  ').map((l, i) => (i === 0 ? l : l)),
    '  ;',
    '',
    '  IF expected_matches IS NULL THEN',
    "    RAISE EXCEPTION 'expected_matches is not set (matched % PUBLISHABLE rows). Run READONLY-COUNT-mth-safer-hhg-backfill-20261223.sql, then regenerate with --expected-matches=N.', matched;",
    '  END IF;',
    '  IF matched <> expected_matches THEN',
    "    RAISE EXCEPTION 'matched % PUBLISHABLE rows, expected %. Nothing written.', matched, expected_matches;",
    '  END IF;',
    '  IF conflicting > 0 THEN',
    "    RAISE EXCEPTION '% matched rows already hold a different _safer_hhg_audit (ids: %). Nothing written.', conflicting, left(conflict_sample, 500);",
    '  END IF;',
    '',
    '  to_write := matched - identical;',
    '  UPDATE public.companies AS c',
    `     SET fmcsa_raw = coalesce(c.fmcsa_raw, '{}'::jsonb) || jsonb_build_object(`,
    `           '${AUDIT_KEY}', s.audit || jsonb_build_object('raw_was_null', c.fmcsa_raw IS NULL))`,
    '    FROM safer_hhg_audit_src_20261223 AS s',
    `   WHERE ${NORMALIZED_USDOT} = s.usdot`,
    "     AND c.publication_state = 'PUBLISHABLE'",
    `     AND (c.fmcsa_raw IS NULL OR (jsonb_typeof(c.fmcsa_raw) = 'object' AND NOT c.fmcsa_raw ? '${AUDIT_KEY}'));`,
    '  GET DIAGNOSTICS written = ROW_COUNT;',
    '  IF written <> to_write THEN',
    "    RAISE EXCEPTION 'wrote % rows, expected % (matched % minus % already identical). Rolled back.', written, to_write, matched, identical;",
    '  END IF;',
    "  RAISE NOTICE 'SAFER HHG backfill: matched %, already identical %, written %', matched, identical, written;",
    'END',
    '$apply$;',
    '',
    'COMMIT;',
    '',
  ].join('\n');
}

/**
 * Rollback draft. Removes only this backfill's own audit (source_sha256 match) from rows
 * whose fmcsa_raw is a JSON object. Arrays, scalars, and rows without this audit are
 * never touched, whatever their publication_state. A row whose fmcsa_raw was NULL before
 * the apply, and holds nothing else now, goes back to NULL. A repeated rollback writes
 * nothing.
 */
export function renderRollbackSql() {
  return [
    ...NOT_APPLIED_HEADER,
    '-- Rollback for mth-safer-hhg-backfill-20261223-NOT-APPLIED.sql.',
    '-- Generated by scripts/generate-safer-hhg-backfill-sql.mjs. Do not edit by hand.',
    `-- Removes only fmcsa_raw.${AUDIT_KEY} written from results.csv ${SOURCE_SHA256},`,
    '-- and only where fmcsa_raw is a JSON object. Every other key is kept. A row that was',
    '-- NULL before the apply and holds nothing else is set back to NULL.',
    '-- A repeated rollback writes nothing. updated_at on rows it writes is set by the',
    '-- companies_updated_at trigger and cannot be restored without a schema change.',
    '',
    'BEGIN;',
    '',
    'DO $rollback$',
    'DECLARE',
    '  removed integer;',
    'BEGIN',
    '  UPDATE public.companies AS c',
    '     SET fmcsa_raw = CASE',
    `           WHEN c.fmcsa_raw -> '${AUDIT_KEY}' ->> 'raw_was_null' = 'true'`,
    `            AND c.fmcsa_raw - '${AUDIT_KEY}' = '{}'::jsonb THEN NULL`,
    `           ELSE c.fmcsa_raw - '${AUDIT_KEY}'`,
    '         END',
    "   WHERE jsonb_typeof(c.fmcsa_raw) = 'object'",
    `     AND jsonb_typeof(c.fmcsa_raw -> '${AUDIT_KEY}') = 'object'`,
    `     AND c.fmcsa_raw -> '${AUDIT_KEY}' ->> 'source_sha256' = '${SOURCE_SHA256}';`,
    '  GET DIAGNOSTICS removed = ROW_COUNT;',
    "  RAISE NOTICE 'SAFER HHG backfill rollback: removed % audits', removed;",
    'END',
    '$rollback$;',
    '',
    'COMMIT;',
    '',
  ].join('\n');
}

/**
 * Read-only count for the Founder: companies matching a source USDOT, by
 * publication_state (NULL included), with NULL and non-object fmcsa_raw counts.
 * Runs in a READ ONLY transaction and ends with ROLLBACK.
 */
export function renderReadOnlyCountSql(rows) {
  const pairs = rows.map((r) => `(${sqlLiteral(r.usdot)}, ${sqlLiteral(r.category)})`);
  const lines = [];
  for (let i = 0; i < pairs.length; i += 6) lines.push('    ' + pairs.slice(i, i + 6).join(', '));
  return [
    '-- READ ONLY. Writes nothing: READ ONLY transaction, ended with ROLLBACK.',
    '-- Generated by scripts/generate-safer-hhg-backfill-sql.mjs. Do not edit by hand.',
    `-- Source: results.csv, SHA-256 ${SOURCE_SHA256} (${rows.length} USDOTs).`,
    '-- Counts companies whose normalized usdot_number (digits only, leading zeros removed)',
    '-- matches a source USDOT, by publication_state (NULL shown as (NULL)), with how many',
    '-- have NULL or non-object fmcsa_raw, how many already hold an audit, and how many the',
    '-- apply would match (PUBLISHABLE with NULL or object fmcsa_raw). The last row is the total.',
    '',
    'BEGIN TRANSACTION READ ONLY;',
    '',
    'WITH src (usdot, category) AS (',
    '  VALUES',
    lines.join(',\n'),
    '),',
    'matched AS (',
    '  SELECT c.publication_state, c.fmcsa_raw, s.category',
    '    FROM public.companies AS c',
    `    JOIN src AS s ON ${NORMALIZED_USDOT} = s.usdot`,
    ')',
    'SELECT CASE WHEN grouping(publication_state) = 1 THEN \'TOTAL\'',
    "            ELSE coalesce(publication_state, '(NULL)') END AS publication_state,",
    '       count(*) AS matched_companies,',
    "       count(*) FILTER (WHERE fmcsa_raw IS NULL) AS fmcsa_raw_null,",
    "       count(*) FILTER (WHERE fmcsa_raw IS NOT NULL AND jsonb_typeof(fmcsa_raw) <> 'object') AS fmcsa_raw_non_object,",
    `       count(*) FILTER (WHERE jsonb_typeof(fmcsa_raw) = 'object' AND fmcsa_raw ? '${AUDIT_KEY}') AS already_has_audit,`,
    "       count(*) FILTER (WHERE category = 'authorized_hhg_mover') AS authorized_hhg_mover,",
    "       count(*) FILTER (WHERE category <> 'authorized_hhg_mover') AS other_categories,",
    "       count(*) FILTER (WHERE publication_state = 'PUBLISHABLE' AND (fmcsa_raw IS NULL OR jsonb_typeof(fmcsa_raw) = 'object')) AS apply_would_match",
    '  FROM matched',
    ' GROUP BY GROUPING SETS ((publication_state), ())',
    ' ORDER BY grouping(publication_state), publication_state NULLS FIRST;',
    '',
    'ROLLBACK;',
    '',
  ].join('\n');
}

function parseExpectedMatches(argv) {
  const arg = argv.find((a) => a.startsWith('--expected-matches='));
  if (!arg) return null;
  const value = Number(arg.slice('--expected-matches='.length));
  if (!Number.isInteger(value) || value < 0) throw new Error(`bad ${arg}`);
  return value;
}

function main(argv) {
  const input = argv.find((a) => !a.startsWith('--'));
  if (!input) {
    console.error('usage: node scripts/generate-safer-hhg-backfill-sql.mjs <results.csv> [--check]');
    process.exit(2);
  }
  const rows = loadAuditRows(readFileSync(input));
  const outputs = [
    [APPLY_PATH, renderApplySql(rows, { expectedMatches: parseExpectedMatches(argv) })],
    [ROLLBACK_PATH, renderRollbackSql()],
    [COUNT_PATH, renderReadOnlyCountSql(rows)],
  ];
  if (argv.includes('--check')) {
    let stale = false;
    for (const [path, content] of outputs) {
      let current = '';
      try {
        current = readFileSync(path, 'utf8');
      } catch {}
      if (current !== content) {
        console.error(`stale: ${path}`);
        stale = true;
      }
    }
    process.exit(stale ? 1 : 0);
  }
  for (const [path, content] of outputs) {
    writeFileSync(path, content);
    console.log(`${path}  sha256=${createHash('sha256').update(content).digest('hex')}`);
  }
}

/** True when run as `node scripts/generate-safer-hhg-backfill-sql.mjs`. Case-insensitive on Windows. */
function isMain() {
  if (!process.argv[1]) return false;
  const self = fileURLToPath(import.meta.url);
  const invoked = resolve(process.argv[1]);
  return process.platform === 'win32' ? self.toLowerCase() === invoked.toLowerCase() : self === invoked;
}

if (isMain()) {
  main(process.argv.slice(2));
}
