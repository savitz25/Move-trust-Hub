/**
 * One USD formatter for Move Quote Check and Compare Two Estimates.
 * Whole dollars stay without cents ($2,015). Any fraction shows two decimals ($2,216.50).
 */
export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount)) return '$0';
  const cents = Math.round((amount + Number.EPSILON) * 100);
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(cents / 100);
}
