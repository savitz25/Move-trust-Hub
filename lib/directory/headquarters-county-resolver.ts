import { resolveDestinationsFromHeadquarters } from '@/lib/destinations/resolve-from-headquarters';
import { stateCodeToSlug, type HeadquartersCountyResolver } from '@/lib/directory/coverage-filter';

/**
 * Server-side county lookup for the directory county filter: the same headquarters resolver the
 * county guides use (county seat, aliases and market cities), limited to the selected state.
 * Kept out of coverage-filter.ts so the client bundle does not carry the markets table.
 */
export const resolvedHeadquartersCountySlugs: HeadquartersCountyResolver = (company, stateCode) => {
  const stateSlug = stateCodeToSlug(stateCode);
  if (!stateSlug) return [];
  return resolveDestinationsFromHeadquarters({
    headquarters: company.headquarters,
    fmcsaRaw: company.fmcsaRaw ?? null,
  })
    .filter((assignment) => assignment.stateSlug === stateSlug)
    .map((assignment) => assignment.countySlug);
};
