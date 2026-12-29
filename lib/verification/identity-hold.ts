/**
 * MOVE-CRITICAL-CONTAINMENT-001
 * One read-only hold list. These USDOTs stay in the database.
 * Search QA named these five on 2026-12-24. The rest of that correction
 * list was not in this repo and is not invented here.
 */
export const IDENTITY_HOLD_USDOTS = [
  '72029',
  '173472',
  '4431487',
  '2972001',
  '2861433',
] as const;

const IDENTITY_HOLD_USDOT_SET = new Set<string>(IDENTITY_HOLD_USDOTS);

export function isIdentityHeldUsdot(value: string | null | undefined): boolean {
  const digits = (value ?? '').replace(/\D/g, '');
  if (!digits) return false;
  const trimmed = digits.replace(/^0+/, '') || digits;
  return IDENTITY_HOLD_USDOT_SET.has(digits) || IDENTITY_HOLD_USDOT_SET.has(trimmed);
}

export function isIdentityHeldCompany(company: {
  usdotNumber?: string | null;
}): boolean {
  return isIdentityHeldUsdot(company.usdotNumber);
}
