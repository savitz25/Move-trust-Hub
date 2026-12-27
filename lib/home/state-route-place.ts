import type { UsZipPlace } from '@/lib/geo/lookup-us-zip';
import { US_STATES } from '@/lib/verify-dot/us-states';

/**
 * Geographic center of each state, used only to order a state-wide shortlist
 * when the visitor did not give a ZIP. This is not a driving distance.
 */
const STATE_CENTROIDS: Record<string, { lat: number; lng: number }> = {
  AL: { lat: 32.8, lng: -86.8 },
  AK: { lat: 64.2, lng: -152.5 },
  AZ: { lat: 34.3, lng: -111.7 },
  AR: { lat: 34.9, lng: -92.4 },
  CA: { lat: 37.2, lng: -119.5 },
  CO: { lat: 39.0, lng: -105.5 },
  CT: { lat: 41.6, lng: -72.7 },
  DE: { lat: 39.0, lng: -75.5 },
  DC: { lat: 38.9, lng: -77.0 },
  FL: { lat: 27.8, lng: -81.7 },
  GA: { lat: 32.7, lng: -83.4 },
  HI: { lat: 20.6, lng: -157.5 },
  ID: { lat: 44.4, lng: -114.6 },
  IL: { lat: 40.0, lng: -89.2 },
  IN: { lat: 39.9, lng: -86.3 },
  IA: { lat: 42.1, lng: -93.5 },
  KS: { lat: 38.5, lng: -98.3 },
  KY: { lat: 37.5, lng: -85.3 },
  LA: { lat: 31.1, lng: -92.0 },
  ME: { lat: 45.4, lng: -69.2 },
  MD: { lat: 39.0, lng: -76.7 },
  MA: { lat: 42.3, lng: -71.8 },
  MI: { lat: 44.3, lng: -85.4 },
  MN: { lat: 46.3, lng: -94.3 },
  MS: { lat: 32.7, lng: -89.7 },
  MO: { lat: 38.4, lng: -92.5 },
  MT: { lat: 47.0, lng: -109.6 },
  NE: { lat: 41.5, lng: -99.8 },
  NV: { lat: 39.3, lng: -116.6 },
  NH: { lat: 43.7, lng: -71.6 },
  NJ: { lat: 40.2, lng: -74.7 },
  NM: { lat: 34.4, lng: -106.1 },
  NY: { lat: 42.9, lng: -75.5 },
  NC: { lat: 35.6, lng: -79.4 },
  ND: { lat: 47.4, lng: -100.5 },
  OH: { lat: 40.3, lng: -82.8 },
  OK: { lat: 35.6, lng: -97.5 },
  OR: { lat: 44.0, lng: -120.5 },
  PA: { lat: 40.9, lng: -77.8 },
  RI: { lat: 41.7, lng: -71.6 },
  SC: { lat: 33.9, lng: -80.9 },
  SD: { lat: 44.4, lng: -100.2 },
  TN: { lat: 35.8, lng: -86.3 },
  TX: { lat: 31.5, lng: -99.3 },
  UT: { lat: 39.3, lng: -111.7 },
  VT: { lat: 44.1, lng: -72.7 },
  VA: { lat: 37.5, lng: -78.7 },
  WA: { lat: 47.4, lng: -120.5 },
  WV: { lat: 38.6, lng: -80.6 },
  WI: { lat: 44.6, lng: -89.8 },
  WY: { lat: 43.0, lng: -107.6 },
};

/**
 * A whole-state pickup or destination for the Move Plan shortlist, used when the
 * visitor gave only a state (e.g. "New Jersey" or "NJ") and there is no ZIP.
 * Coordinates are the state center so the shortlist can sort by distance.
 * zip stays empty so the page does not pretend a ZIP was entered.
 */
export function statePlaceForRoute(code: string | null | undefined): UsZipPlace | null {
  const value = String(code ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(value)) return null;
  const state = US_STATES.find((s) => s.value === value);
  if (!state) return null;
  const centroid = STATE_CENTROIDS[value];
  return {
    zip: '',
    lat: centroid?.lat ?? Number.NaN,
    lng: centroid?.lng ?? Number.NaN,
    city: '',
    stateCode: state.value,
    stateName: state.label,
    stateSlug: state.label.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, ''),
  };
}