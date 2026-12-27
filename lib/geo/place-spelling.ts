/** Whole-token spelling groups. Matching only — never rewrite a stored city. */
const PLACE_TOKENS: Record<string, string> = {
  ST: 'SAINT',
  SAINT: 'SAINT',
  FT: 'FORT',
  FORT: 'FORT',
  MT: 'MOUNT',
  MOUNT: 'MOUNT',
  PT: 'PORT',
  PORT: 'PORT',
  N: 'NORTH',
  NORTH: 'NORTH',
  S: 'SOUTH',
  SOUTH: 'SOUTH',
  E: 'EAST',
  EAST: 'EAST',
  W: 'WEST',
  WEST: 'WEST',
  BCH: 'BEACH',
  BEACH: 'BEACH',
  HTS: 'HEIGHTS',
  HEIGHTS: 'HEIGHTS',
};

/**
 * Comparison key for a city name. Case and periods are ignored.
 * Abbreviations fold only as whole tokens, so WEST is not rewritten as W + EST.
 */
export function normalizeRecordedCity(city: string | null | undefined): string | null {
  if (!city?.trim()) return null;
  const tokens = city
    .toUpperCase()
    .replace(/\./g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => PLACE_TOKENS[token] ?? token);
  return tokens.length ? tokens.join(' ') : null;
}

/** True when both cities are the same place after spelling normalization. */
export function recordedCitiesMatch(
  searched: string | null | undefined,
  recorded: string | null | undefined
): boolean {
  const left = normalizeRecordedCity(searched);
  const right = normalizeRecordedCity(recorded);
  return Boolean(left && right && left === right);
}
