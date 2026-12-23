const LEGAL_SUFFIXES = new Set([
  'inc',
  'incorporated',
  'llc',
  'llp',
  'lp',
  'corp',
  'corporation',
  'co',
  'company',
  'ltd',
  'limited',
  'plc',
  'pc',
]);

const STATE_CODES = new Set([
  'al', 'ak', 'az', 'ar', 'ca', 'co', 'ct', 'dc', 'de', 'fl', 'ga', 'hi', 'ia', 'id',
  'il', 'in', 'ks', 'ky', 'la', 'ma', 'md', 'me', 'mi', 'mn', 'mo', 'ms', 'mt', 'nc',
  'nd', 'ne', 'nh', 'nj', 'nm', 'nv', 'ny', 'oh', 'ok', 'or', 'pa', 'ri', 'sc', 'sd',
  'tn', 'tx', 'ut', 'va', 'vt', 'wa', 'wi', 'wv', 'wy',
]);

function significant(tokens: string[]): string[] {
  const kept = tokens.filter((token) => !LEGAL_SUFFIXES.has(token) && !STATE_CODES.has(token));
  return kept.length > 0 ? kept : tokens;
}

function tokenizeName(name: string): string[] {
  return significant(
    name
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean),
  );
}

/** Business-name tokens from a BBB profile URL, or null when the URL is not a profile. */
export function bbbBusinessTokens(profileUrl: string): string[] | null {
  let url: URL;
  try {
    url = new URL(profileUrl);
  } catch {
    return null;
  }
  if (!/bbb\.org$/i.test(url.hostname.replace(/^www\./, ''))) return null;
  const match = url.pathname.match(/\/profile\/[^/]+\/([^/]+)/i);
  if (!match?.[1]) return null;
  const slug = match[1].toLowerCase().replace(/-\d{3,}-\d+$/, '');
  const tokens = significant(slug.split('-').filter(Boolean));
  return tokens.length > 0 ? tokens : null;
}

/**
 * True only when the BBB profile slug names the same business as one of the
 * company names. A different legal name is not shown as this company's BBB profile.
 * An unparseable URL does not count as a match.
 */
export function bbbProfileMatchesCompany(
  profileUrl: string | null | undefined,
  names: Array<string | null | undefined>,
): boolean {
  if (!profileUrl?.trim()) return false;
  const bbb = bbbBusinessTokens(profileUrl);
  if (!bbb) return false;
  const bbbKey = bbb.join(' ');
  return names.some((name) => {
    const tokens = name?.trim() ? tokenizeName(name) : [];
    return tokens.length > 0 && tokens.join(' ') === bbbKey;
  });
}
