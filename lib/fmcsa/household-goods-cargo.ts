import { extractCargoCarried } from '@/lib/fmcsa/carrier-fields';

/**
 * Reads the FMCSA cargo-carried list captured in fmcsa_raw.
 * true = the list names Household Goods, false = a list was captured without it,
 * null = no cargo list was captured. Never inferred from a name, USDOT, or MC.
 */
export function householdGoodsCargoListedFromRaw(raw: unknown): boolean | null {
  if (!raw || typeof raw !== 'object') return null;
  const cargo = extractCargoCarried(raw as Record<string, unknown>);
  if (!cargo || !cargo.trim()) return null;
  return /household\s*goods/i.test(cargo);
}
