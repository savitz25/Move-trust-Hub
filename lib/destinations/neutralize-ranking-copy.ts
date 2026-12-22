/**
 * Strip mover-ranking phrases from destination copy.
 * Leaves unrelated "top" uses (weather highs, inbound-state cards) alone.
 */
export function neutralizeRankingCopy(input: string): string {
  let text = input;
  text = text.replace(
    /Costs, Best Movers & Trusted Movers/g,
    'Costs and Moving Companies'
  );
  text = text.replace(/\bBest Movers\b/gi, 'Movers');
  text = text.replace(/\bTop Movers Serving\b/gi, 'Movers serving');
  text = text.replace(/\bTop Movers\b/gi, 'Movers');
  text = text.replace(/\bvetted companies\b/gi, 'listed companies');
  text = text.replace(
    /\bvetted local and regional movers\b/gi,
    'listed local and regional movers'
  );
  text = text.replace(/\bvetted local\b/gi, 'listed local');
  text = text.replace(/\bvetted movers\b/gi, 'listed movers');
  text = text.replace(/\bvetted\b/gi, 'listed');
  return text;
}

export function neutralizeRankingContent<T>(value: T): T {
  if (typeof value === 'string') return neutralizeRankingCopy(value) as T;
  if (Array.isArray(value)) {
    return value.map((item) => neutralizeRankingContent(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      out[key] = neutralizeRankingContent(child);
    }
    return out as T;
  }
  return value;
}
