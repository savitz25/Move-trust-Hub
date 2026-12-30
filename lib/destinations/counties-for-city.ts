import { countyAliasesForCity } from '@/lib/destinations/city-county-aliases';
import { normalizePlace } from '@/lib/fmcsa/refresh/parse-headquarters';
import { getCountiesForState } from '@/lib/local-movers/geography/index';

/**
 * County slugs for a city in one state: county seat or county name match, plus curated aliases.
 * Shared by the headquarters destination resolver and the directory county filter.
 */
export function countiesForCity(stateSlug: string, city: string | null): string[] {
  if (!city) return [];
  const normalizedCity = normalizePlace(city);
  if (!normalizedCity) return [];

  const fromSeatOrName = getCountiesForState(stateSlug)
    .filter((county) => {
      const seat = county.seat ? normalizePlace(county.seat) : '';
      const countyName = normalizePlace(county.name);
      return (
        seat === normalizedCity ||
        seat.includes(normalizedCity) ||
        normalizedCity.includes(seat) ||
        countyName.includes(normalizedCity) ||
        normalizedCity.includes(countyName)
      );
    })
    .map((county) => county.slug);

  const fromAliases = countyAliasesForCity(stateSlug, city);
  return [...new Set([...fromSeatOrName, ...fromAliases])];
}
