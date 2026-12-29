/**
 * Full-directory FMCSA batch refresh, with a CSV of companies held for review.
 * It never deletes a company. --confirm writes FMCSA facts and review holds only.
 *
 * Dry run:
 *   npx tsx --require ./scripts/stub-server-only.cjs scripts/fmcsa-inactive-dot-cleanup.ts --dry-run
 *
 * Live:
 *   npx tsx --require ./scripts/stub-server-only.cjs scripts/fmcsa-inactive-dot-cleanup.ts --confirm
 */
import { mkdirSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { loadEnvLocal } from '../lib/verification/load-env-local';

loadEnvLocal();

const BATCH_SIZE = 40;

function parseArgs(argv: string[]) {
  return {
    dryRun: argv.includes('--dry-run') || !argv.includes('--confirm'),
  };
}

function csvEscape(value: string | null | undefined): string {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

async function main() {
  const { dryRun } = parseArgs(process.argv.slice(2));
  const { runFmcsaBatchRefresh } = await import('../lib/fmcsa/refresh/batch-runner');

  console.log('=== FMCSA Inactive DOT Review List ===');
  console.log(`Mode: ${dryRun ? 'DRY RUN' : 'LIVE'}\n`);

  let offset = 0;
  let totalWithUsdot = 0;
  const allHolds: Array<Record<string, unknown>> = [];
  const batchSummaries: Array<Record<string, unknown>> = [];
  let totalHeld = 0;
  let totalUpdated = 0;

  do {
    const result = await runFmcsaBatchRefresh({
      batch: BATCH_SIZE,
      offset,
      dryRun,
    });

    totalWithUsdot = result.totalWithUsdot;
    totalHeld += result.companiesHeld;
    totalUpdated += result.companiesUpdated;

    for (const hold of result.holds) {
      allHolds.push({ ...hold, dryRun });
    }

    batchSummaries.push({
      offset,
      processed: result.companiesProcessed,
      updated: result.companiesUpdated,
      heldForReview: result.companiesHeld,
      failed: result.companiesFailed,
    });

    console.log(
      `Batch offset ${offset}: ${result.companiesProcessed} processed, ${result.companiesUpdated} updated, ${result.companiesHeld} held for review`
    );

    if (result.companiesSelected === 0) break;
    offset = result.nextOffset;
  } while (offset < totalWithUsdot);

  const outDir = resolve(process.cwd(), 'scripts/output');
  mkdirSync(outDir, { recursive: true });
  const date = new Date().toISOString().slice(0, 10);
  const csvPath = resolve(
    outDir,
    `inactive-dot-review-${dryRun ? 'dry-run-' : ''}${date}.csv`
  );
  const jsonPath = resolve(
    outDir,
    `inactive-dot-review-${dryRun ? 'dry-run-' : ''}${date}.json`
  );

  const header =
    'id,slug,name,usdot_number,mc_number,headquarters,reason,detail,status';
  const csvLines = allHolds.map((r) =>
    [
      r.id,
      r.slug,
      r.name,
      r.usdot_number,
      r.mc_number,
      r.headquarters,
      r.reason,
      r.detail,
      dryRun ? 'would_hold' : 'held_for_review',
    ]
      .map((v) => csvEscape(String(v ?? '')))
      .join(',')
  );
  writeFileSync(csvPath, [header, ...csvLines].join('\n'), 'utf8');

  const log = {
    executedAt: new Date().toISOString(),
    dryRun,
    totalWithUsdot,
    totalUpdated,
    totalHeld,
    batchSummaries,
    holds: allHolds,
  };
  writeFileSync(jsonPath, JSON.stringify(log, null, 2), 'utf8');

  console.log('\n=== Summary ===');
  console.log(`Companies scanned (with USDOT): ${totalWithUsdot}`);
  console.log(`Updated: ${totalUpdated}`);
  console.log(`Held for review: ${totalHeld}`);
  console.log(`Review CSV: ${csvPath}`);
  console.log(`Change log: ${jsonPath}`);

  if (dryRun) {
    console.log('\nDry run complete. Re-run with --confirm to apply.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});