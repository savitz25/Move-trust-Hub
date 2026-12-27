/**
 * Same-USDOT supplemental list retention.
 * No path aliases: plain Node loads this through a relative `.ts` import.
 */

export const FMCSA_SUPPLEMENTAL_LIST_KEYS = [
  'cargoCarried',
  'operationClassification',
  'authority',
  'oos',
] as const;

export type FmcsaSupplementalListKey = (typeof FMCSA_SUPPLEMENTAL_LIST_KEYS)[number];

/** One QCMobile supplemental list. A failed request is marked and has no array. */
export type FmcsaSupplemental = {
  cargoCarried?: unknown[];
  operationClassification?: unknown[];
  authority?: unknown[];
  oos?: unknown[];
  failedRequests?: Partial<Record<FmcsaSupplementalListKey, true>>;
};

function supplementalRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/**
 * A failed list keeps its previous rows only for the same USDOT.
 * A successful list, including an empty one, replaces that key.
 * A failed list for a different USDOT is omitted and still marked failed.
 */
export function retainFetchedSupplemental(
  storedSupplemental: unknown,
  fetchedSupplemental: unknown,
  sameUsdot: boolean
): FmcsaSupplemental {
  const stored = supplementalRecord(storedSupplemental) ?? {};
  const fetched = supplementalRecord(fetchedSupplemental) ?? {};
  const failed = supplementalRecord(fetched.failedRequests) ?? {};
  const next: FmcsaSupplemental = {};
  const failedRequests: Partial<Record<FmcsaSupplementalListKey, true>> = {};
  for (const key of FMCSA_SUPPLEMENTAL_LIST_KEYS) {
    const requestFailed = failed[key] === true && !Array.isArray(fetched[key]);
    if (requestFailed) {
      failedRequests[key] = true;
      if (sameUsdot && Array.isArray(stored[key])) next[key] = stored[key] as unknown[];
      continue;
    }
    if (Array.isArray(fetched[key])) next[key] = fetched[key] as unknown[];
  }
  if (Object.keys(failedRequests).length > 0) next.failedRequests = failedRequests;
  return next;
}
