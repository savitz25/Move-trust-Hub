import type { GooglePlacesData } from '@/lib/verification/types';

/** Public Google Maps URL for a Places API (New) place_id. No place ID → no link. */
export function googleMapsProfileUrl(
  data: Pick<GooglePlacesData, 'place_id' | 'name'>
): string | null {
  const placeId = data.place_id?.trim();
  if (!placeId) return null;
  const query = encodeURIComponent(data.name?.trim() || 'moving company');
  return `https://www.google.com/maps/search/?api=1&query=${query}&query_place_id=${encodeURIComponent(placeId)}`;
}

export function hasDisplayableGoogleReviews(
  data: GooglePlacesData | null | undefined
): data is GooglePlacesData {
  return Boolean(data && data.status === 'ok' && data.rating != null && data.rating > 0);
}