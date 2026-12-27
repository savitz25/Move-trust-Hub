/** Public FMCSA SAFER snapshot for a USDOT. Null when the number is too short. */
export function fmcsaProfileHref(usdot: string | undefined | null): string | null {
  const digits = String(usdot ?? '').replace(/\D/g, '');
  if (digits.length < 5) return null;
  return `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=${digits}`;
}

export const MOVE_PLAN_HREF = '/my-move';
