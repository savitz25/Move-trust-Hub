#!/usr/bin/env node
/**
 * Step 2, Nationwide SAFER HHG backfill: SQL draft generator. NOT APPLIED.
 *
 * Reads the Dec 23 2026 SAFER HHG audit results.csv, checks its SHA-256 and shape,
 * and writes two drafts. Neither draft is ever run by this script.
 *   supabase/drafts/mth-safer-hhg-backfill-20261223-NOT-APPLIED.sql
 *   supabase/drafts/ROLLBACK-mth-safer-hhg-backfill-20261223-NOT-APPLIED.sql
 *
 * Output is deterministic: rows are sorted by numeric USDOT, there are no
 * timestamps, and lines end in LF. The same input always gives the same bytes.
 * The script never connects to a database.
 *
 * Usage:
 *   node scripts/generate-safer-hhg-backfill-sql.mjs <path-to-results.csv> [--check]
 * With --check it writes nothing and exits 1 when the committed drafts differ.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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

export function renderApplySql(rows) {
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  for (const r of rows) counts[r.category]++;
  const values = rows.map(
    (r) => `    (${[r.usdot, ...AUDIT_FIELDS.map((f) => r[f])].map(sqlLiteral).join(', ')})`
  );
  return [
    ...NOT_APPLIED_HEADER,
    '-- Step 2, Nationwide SAFER HHG backfill (Dec 23 2026 SAFER audit).',
    '-- Generated by scripts/generate-safer-hhg-backfill-sql.mjs. Do not edit by hand.',
    `-- Source: results.csv, SHA-256 ${SOURCE_SHA256}`,
    `-- Rows: ${rows.length} (${rows.length} unique USDOTs).`,
    ...CATEGORIES.map((c) => `--   ${c}: ${counts[c]}`),
    '--',
    '-- Writes one additive top-level key, fmcsa_raw._safer_hhg_audit, on companies whose',
    "-- publication_state is 'PUBLISHABLE' and whose normalized usdot_number (digits only,",
    '-- leading zeros removed) equals a source USDOT. Rows whose fmcsa_raw is a non-object',
    '-- JSON value are skipped.',
    '-- It does not change fmcsa_raw.cargoCarried, _supplemental, or any other QCMobile key.',
    '-- It does not touch RLS, policies, grants, columns, or any other table.',
    '-- Audit values are copied verbatim from results.csv. Empty cells become JSON null.',
    '-- Rollback: ROLLBACK-mth-safer-hhg-backfill-20261223-NOT-APPLIED.sql',
    '',
    'BEGIN;',
    '',
    'WITH src (usdot, category, hhg_carrier, hhg_broker, hhg_forwarder, usdot_status, oos_date, safer_data_as_of, looked_up_at) AS (',
    '  VALUES',
    values.join(',\n'),
    ')',
    'UPDATE public.companies AS c',
    "SET fmcsa_raw = coalesce(c.fmcsa_raw, '{}'::jsonb) || jsonb_build_object(",
    "  '_safer_hhg_audit', jsonb_build_object(",
    "    'category', src.category::text,",
    "    'hhg_carrier', src.hhg_carrier::text,",
    "    'hhg_broker', src.hhg_broker::text,",
    "    'hhg_forwarder', src.hhg_forwarder::text,",
    "    'usdot_status', src.usdot_status::text,",
    "    'oos_date', src.oos_date::text,",
    "    'safer_data_as_of', src.safer_data_as_of::text,",
    "    'looked_up_at', src.looked_up_at::text,",
    `    'source_sha256', '${SOURCE_SHA256}'`,
    '  )',
    ')',
    'FROM src',
    "WHERE c.publication_state = 'PUBLISHABLE'",
    "  AND (c.fmcsa_raw IS NULL OR jsonb_typeof(c.fmcsa_raw) = 'object')",
    "  AND ltrim(regexp_replace(coalesce(c.usdot_number, ''), '\\D', '', 'g'), '0') = src.usdot::text;",
    '',
    'COMMIT;',
    '',
  ].join('\n');
}

export function renderRollbackSql() {
  return [
    ...NOT_APPLIED_HEADER,
    '-- Rollback for mth-safer-hhg-backfill-20261223-NOT-APPLIED.sql.',
    '-- Generated by scripts/generate-safer-hhg-backfill-sql.mjs. Do not edit by hand.',
    '-- Removes only the top-level fmcsa_raw._safer_hhg_audit key. Every other key is kept.',
    '',
    'BEGIN;',
    '',
    "UPDATE public.companies SET fmcsa_raw = fmcsa_raw - '_safer_hhg_audit' WHERE fmcsa_raw ? '_safer_hhg_audit';",
    '',
    'COMMIT;',
    '',
  ].join('\n');
}

function main(argv) {
  const input = argv.find((a) => !a.startsWith('--'));
  if (!input) {
    console.error('usage: node scripts/generate-safer-hhg-backfill-sql.mjs <results.csv> [--check]');
    process.exit(2);
  }
  const rows = loadAuditRows(readFileSync(input));
  const outputs = [
    [APPLY_PATH, renderApplySql(rows)],
    [ROLLBACK_PATH, renderRollbackSql()],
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

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2));
}
