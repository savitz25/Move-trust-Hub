import { findReviewedSaferSnapshot } from '@/lib/fmcsa/authority-display';
import { reviewedSaferSnapshots } from '@/lib/fmcsa/reviewed-safer-snapshots';

/** Digits only, without leading zeroes. Empty input is null. */
export function mcDigits(value: string | null | undefined): string | null {
  const digits = String(value ?? '').replace(/\D/g, '').replace(/^0+/, '');
  return digits || null;
}

/**
 * Official MC digits from a reviewed SAFER snapshot.
 * Null when this USDOT has no reviewed snapshot.
 */
export function officialMcDigits(usdot: string | null | undefined): string[] | null {
  const snapshot = findReviewedSaferSnapshot(usdot);
  if (!snapshot) return null;
  return snapshot.mcNumbers
    .map((value) => value.replace(/\D/g, '').replace(/^0+/, ''))
    .filter((value) => value.length > 0);
}

/** USDOTs whose reviewed SAFER snapshot lists this MC. */
export function usdotsForOfficialMc(mc: string | null | undefined): string[] {
  const digits = mcDigits(mc);
  if (!digits) return [];
  return reviewedSaferSnapshots
    .filter((snapshot) =>
      snapshot.mcNumbers.some((value) => value.replace(/\D/g, '').replace(/^0+/, '') === digits),
    )
    .map((snapshot) => snapshot.usdot);
}

/**
 * An MC search hits a company when the reviewed SAFER MC matches.
 * Companies with no snapshot still match their stored MC.
 * A stored MC that the snapshot rejects does not match.
 */
export function searchedMcAcceptsCompany(
  usdot: string | null | undefined,
  storedMc: string | null | undefined,
  queryMc: string | null | undefined,
): boolean {
  const query = mcDigits(queryMc);
  if (!query) return false;
  const official = officialMcDigits(usdot);
  if (official) return official.includes(query);
  return mcDigits(storedMc) === query;
}

/** MC digits to show. The reviewed SAFER list wins when one exists. */
export function mcDigitsForDisplay(
  usdot: string | null | undefined,
  storedMc: string | null | undefined,
): string {
  const official = officialMcDigits(usdot);
  if (official?.length) return official.join(', ');
  return mcDigits(storedMc) ?? '';
}
