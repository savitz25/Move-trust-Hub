import backfill from '@/data/fmcsa/fl-nj-hhg-authority.json';

type BackfillRow = { householdGoodsMotorCarrier?: boolean };

const rows = (backfill as { rows?: Record<string, BackfillRow> }).rows ?? {};

/** True only when a fetched SAFER authority cell lists Motor Carrier of Household Goods. */
export function hasBackfilledHouseholdGoodsMotorCarrier(
  usdot: string | null | undefined
): boolean {
  const digits = String(usdot ?? '').replace(/\D/g, '').replace(/^0+/, '');
  if (!digits) return false;
  return rows[digits]?.householdGoodsMotorCarrier === true;
}
