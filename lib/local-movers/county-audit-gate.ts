import { saferHhgAuditCategoryFromRaw } from '@/lib/fmcsa/household-goods-cargo';

/**
 * When a SAFER HHG audit is on file, only authorized_hhg_mover may be listed. That includes
 * an audit that names another USDOT, which confirms nothing about this company.
 * No audit on file: true, and the county list keeps its other rules.
 */
export function saferAuditAllowsListing(
  fmcsaRaw: unknown,
  usdot: string | null | undefined
): boolean {
  const category = saferHhgAuditCategoryFromRaw(fmcsaRaw, usdot ?? null);
  return category === null || category === 'authorized_hhg_mover';
}
