import { normalizePlaceQuery } from '@/lib/geo/us-place-index';

/**
 * Downtown ZIPs whose place name is the city itself.
 * Zippopotam's first row for "Chicago" is 60064 (North Chicago, Lake County).
 */
export const ANCHOR_CITY_ZIPS: Record<string, string> = {
  'chicago|il': '60601',
  'houston|tx': '77002',
  'new york|ny': '10001',
  'new york city|ny': '10001',
  'los angeles|ca': '90012',
  'philadelphia|pa': '19103',
};

export type CityZipCandidate = {
  name?: string;
  zip?: string;
  lat?: string;
  lng?: string;
};

/**
 * Pick a ZIP whose place name is the requested city.
 * Prefer a known downtown anchor when that ZIP is in the list.
 */
export function pickRepresentativeCityZip(
  city: string,
  stateCode: string,
  places: CityZipCandidate[],
): CityZipCandidate | null {
  if (!places.length) return null;
  const wanted = normalizePlaceQuery(city);
  const exact = places.filter(
    (place) => normalizePlaceQuery(place.name || '') === wanted && place.zip,
  );
  const pool = exact.length ? exact : places.filter((place) => place.zip);
  if (!pool.length) return null;
  const anchor = ANCHOR_CITY_ZIPS[`${wanted}|${stateCode.trim().toLowerCase()}`];
  if (anchor) {
    const anchored =
      pool.find((place) => place.zip === anchor) ||
      places.find(
        (place) =>
          place.zip === anchor && normalizePlaceQuery(place.name || '') === wanted,
      );
    if (anchored?.zip) return anchored;
  }
  return pool[0] ?? null;
}
