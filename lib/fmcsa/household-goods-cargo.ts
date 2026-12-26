import { extractCargoCarried } from '@/lib/fmcsa/carrier-fields';
import { unwrapFmcsaCarrier } from '@/lib/fmcsa/regulatory-evidence';

/**
 * Reads the FMCSA cargo-carried list captured in fmcsa_raw (root `_supplemental`,
 * inline, or a nested QCMobile carrier object).
 * true = a non-empty list names Household Goods.
 * false = a non-empty list was captured without Household Goods (confirmed non-HHG).
 * null = no list, or an empty list, was captured. Callers fall back to other evidence.
 * Never inferred from a name, USDOT, or MC.
 */
export function householdGoodsCargoListedFromRaw(raw: unknown): boolean | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidates = [raw as Record<string, unknown>, unwrapFmcsaCarrier(raw)];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const cargo = extractCargoCarried(candidate);
    if (cargo && cargo.trim()) return /household\s*goods/i.test(cargo);
  }
  return null;
}
