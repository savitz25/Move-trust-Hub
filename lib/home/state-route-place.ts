import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import { US_STATES } from '@/lib/verify-dot/us-states';

/**
 * A whole-state pickup or destination for the Move Plan shortlist, used when the
 * visitor gave only a state (e.g. "New Jersey" or "NJ") and there is no ZIP.
 * It has no city, ZIP, or coordinates, so movers can only be matched by state.
 */
export function statePlaceForRoute(code: string | null | undefined): UsZipPlace | null {
  const value = String(code ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(value)) return null;
  const state = US_STATES.find((s) => s.value === value);
  if (!state) return null;
  return {
    zip: '',
    lat: Number.NaN,
    lng: Number.NaN,
    city: '',
    stateCode: state.value,
    stateName: state.label,
    stateSlug: state.label.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, ''),
  };
}
