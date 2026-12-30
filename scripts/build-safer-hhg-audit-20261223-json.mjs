#!/usr/bin/env node
/**
 * MOVE-GOOGLE-SEO-RECOVERY-001 item 2: bundle the Dec 23 2026 SAFER household-goods audit for
 * read-only label use, without applying the database backfill.
 *
 * Reads the NOT-APPLIED draft (the generated, reviewed source of the backfill) and writes
 * data/fmcsa/safer-hhg-audit-20261223.json. Nothing here touches the database. The draft's
 * SHA-256 is recorded so the bundle can be traced to the exact file.
 *
 *   node scripts/build-safer-hhg-audit-20261223-json.mjs
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const DRAFT = 'supabase/drafts/mth-safer-hhg-backfill-20261223-NOT-APPLIED.sql';
const OUT = 'data/fmcsa/safer-hhg-audit-20261223.json';

const sql = readFileSync(DRAFT, 'utf8');
const draftSha256 = createHash('sha256').update(readFileSync(DRAFT)).digest('hex');
const source = /results\.csv, SHA-256 ([0-9a-f]{64})/.exec(sql)?.[1] ?? null;
const expected = Number(/-- Rows: (\d+)/.exec(sql)?.[1] ?? NaN);

const F = "('[^']*'|NULL)";
const tuple = new RegExp(`^\\s*\\('(\\d+)', '([a-z_]+)', ${Array(7).fill(F).join(', ')}\\),?$`, 'gm');
const value = (field) => (field === 'NULL' ? null : field.slice(1, -1));
const rows = {};
let m;
while ((m = tuple.exec(sql))) {
  const [, usdot, category, carrier, broker, forwarder, status, oos, asOf, lookedUp] = m;
  if (rows[usdot]) throw new Error(`duplicate USDOT ${usdot}`);
  // [category, hhg_carrier, hhg_broker, hhg_forwarder, usdot_status, oos_date, safer_data_as_of, looked_up_at]
  rows[usdot] = [category, ...[carrier, broker, forwarder, status, oos, asOf, lookedUp].map(value)];
}
const count = Object.keys(rows).length;
if (count !== expected) throw new Error(`parsed ${count} rows, draft header says ${expected}`);

const out = {
  source: 'FMCSA SAFER Company Snapshot household-goods audit (Dec 23 2026)',
  retrievedAt: '2026-12-23',
  draft: DRAFT,
  draftSha256,
  resultsCsvSha256: source,
  note: 'Read-only label source. The database backfill is not applied. Columns: category, hhg_carrier, hhg_broker, hhg_forwarder, usdot_status, oos_date, safer_data_as_of, looked_up_at.',
  rowCount: count,
  rows,
};
writeFileSync(OUT, `${JSON.stringify(out)}\n`);
console.log(`wrote ${OUT}: ${count} rows, draft sha256 ${draftSha256}`);
