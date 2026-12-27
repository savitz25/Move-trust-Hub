/**
 * Optional compact save of a two-estimate comparison (device-local).
 */

export type SavedCompareSummary = {
  id: string;
  savedAt: string;
  companyA: string;
  companyB: string;
  priceA?: string;
  priceB?: string;
  calloutTitles: string[];
  toolPath: string;
};

export const QUOTE_CHECK_COMPARE_SUMMARIES_KEY = 'mth-quote-check-compare-summaries-v1';

export function saveCompareSummary(
  input: Omit<SavedCompareSummary, 'id' | 'savedAt' | 'toolPath'>
): SavedCompareSummary {
  const row: SavedCompareSummary = {
    ...input,
    id: `qcc_${Date.now().toString(36)}`,
    savedAt: new Date().toISOString(),
    toolPath: '/tools/move-quote-check/compare',
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(QUOTE_CHECK_COMPARE_SUMMARIES_KEY);
    } catch {
      /* ignore */
    }
  }
  return row;
}
