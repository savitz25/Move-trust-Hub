/**
 * Repair published company enrichment.
 * MOVE-CRITICAL-CONTAINMENT-001: this script does not copy stored Google
 * content and does not write company rows.
 *
 * Run: npx tsx --require ./scripts/stub-server-only.cjs scripts/repair-company-enrichment.ts <company-slug>
 */
async function main() {
  const slug = process.argv[2]?.trim();
  if (!slug) {
    console.error('Usage: repair-company-enrichment.ts <company-slug>');
    process.exit(1);
  }

  console.error(
    'MOVE-CRITICAL-CONTAINMENT-001: this repair does not copy stored Google content and does not write.'
  );
  process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
