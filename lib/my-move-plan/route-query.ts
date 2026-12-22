import type { ConfirmedPlace } from '@/components/location/location-place-input';

const isZip = (zip: string | null | undefined): zip is string => typeof zip === 'string' && /^\d{5}$/.test(zip);

/**
 * Query string for /api/home-route from the confirmed route places.
 * A pickup with a ZIP keeps the ZIP route (unchanged). A pickup with only a
 * state, such as "New Jersey", asks for the state-level shortlist.
 */
export function homeRouteQuery(
  fromPlace: ConfirmedPlace | null,
  toPlace: ConfirmedPlace | null
): string | null {
  if (!fromPlace) return null;
  const params = new URLSearchParams();
  if (isZip(fromPlace.zip)) {
    params.set('from', fromPlace.zip);
    if (isZip(toPlace?.zip)) params.set('to', toPlace!.zip!);
    return params.toString();
  }
  const fromState = String(fromPlace.stateCode ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(fromState)) return null;
  params.set('fromState', fromState);
  if (isZip(toPlace?.zip)) {
    params.set('to', toPlace!.zip!);
  } else {
    const toState = String(toPlace?.stateCode ?? '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(toState)) params.set('toState', toState);
  }
  return params.toString();
}
