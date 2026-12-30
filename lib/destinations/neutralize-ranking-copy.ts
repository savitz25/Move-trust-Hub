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
  text = text.replace(/\bvetted companies\b/gi, 'checked companies');
  text = text.replace(
    /\bvetted local and regional movers\b/gi,
    'checked local and regional movers'
  );
  text = text.replace(/\bvetted local\b/gi, 'checked local');
  text = text.replace(/\bvetted movers\b/gi, 'checked movers');
  text = text.replace(/\bvetted\b/gi, 'checked');
  text = text.replace(/compare reputation scores/gi, 'compare licensing records');
  text = text.replace(
    /compare reputation, reviews, and/gi,
    'compare licensing, reviews, and'
  );
  text = text.replace(
    /compare reputation and services/gi,
    'compare licensing and services'
  );
  text = text.replace(/\bReputation methodology\b/g, 'Evidence methodology');
  text = text.replace(/\breputation methodology\b/g, 'evidence methodology');
  text = text.replace(/\bpublic rankings\b/gi, 'the public directory');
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
