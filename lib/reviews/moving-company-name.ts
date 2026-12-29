/**
 * Name policy for moving_companies rows created from a review.
 *
 * A caller-supplied companyName may seed a *new* row. It must never rename
 * an existing row. Placeholder "DOT 123 Carrier" names may upgrade from the
 * directory or FMCSA legal name only.
 */

export function isPlaceholderMovingCompanyName(name: string): boolean {
  return /^DOT\s+\d+\s+Carrier$/i.test(name) || /^MC\s+\d+\s+Carrier$/i.test(name);
}

export function resolvedMovingCompanyName(params: {
  currentName?: string | null;
  callerName?: string | null;
  directoryName?: string | null;
  fmcsaLegalName?: string | null;
  parsedDisplay: string;
}): string {
  const caller = params.callerName?.trim() || '';
  const directory = params.directoryName?.trim() || '';
  const fmcsa = params.fmcsaLegalName?.trim() || '';
  const current = params.currentName?.trim() || '';
  const fallback = `${params.parsedDisplay} Carrier`;

  if (current) {
    if (isPlaceholderMovingCompanyName(current)) {
      return directory || fmcsa || current;
    }
    return current;
  }

  return caller || directory || fmcsa || fallback;
}
