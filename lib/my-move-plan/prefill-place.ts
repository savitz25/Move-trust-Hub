import type { ConfirmedPlace } from '@/components/location/location-place-input';
import type { PlaceResolveResult, PlaceSearchHit } from '@/lib/geo/us-place-types';
import { US_STATES } from '@/lib/verify-dot/us-states';

/**
 * Turns a route prefill (from the homepage search, e.g. ?from=New+Jersey&to=Florida)
 * into a confirmed place, so "Continue to shortlist" works without a dropdown pick.
 * Only unambiguous text is confirmed; anything else stays for the visitor to pick.
 */

function normalize(text: string): string {
  return text.toLowerCase().replace(/[.]/g, '').replace(/\s+/g, ' ').trim();
}

export function stateSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
}

/** A whole-state place for an exact state name or two-letter code, else null. */
export function statePlaceFromText(text: string): ConfirmedPlace | null {
  const q = normalize(text).replace(/^(the )?state of /, '');
  if (!q) return null;
  const state = US_STATES.find(
    (s) => normalize(s.label) === q || s.value.toLowerCase() === q
  );
  if (!state) return null;
  const slug = stateSlug(state.label);
  return {
    kind: 'city',
    label: state.label,
    city: '',
    stateCode: state.value,
    stateSlug: slug,
    zip: null,
    moversHref: `/local-movers/${slug}`,
    countySlug: null,
    countyName: null,
  };
}

/** The search hit that exactly matches "City" or "City, ST", else null. */
export function exactCityHit(text: string, hits: PlaceSearchHit[]): PlaceSearchHit | null {
  const q = normalize(text);
  if (!q) return null;
  const [cityPart, statePart] = q.split(',').map((part) => part.trim());
  const matches = hits.filter((hit) => {
    if (normalize(hit.label) === q) return true;
    if (normalize(hit.city) !== cityPart) return false;
    if (!statePart) return true;
    return (
      hit.stateCode.toLowerCase() === statePart || normalize(hit.stateName) === statePart
    );
  });
  // A bare city name that exists in several states is ambiguous: let the visitor pick.
  if (!statePart && matches.length > 1) return null;
  return matches[0] ?? null;
}

function placeFromResolve(kind: ConfirmedPlace['kind'], data: PlaceResolveResult): ConfirmedPlace {
  return {
    kind,
    label: data.label,
    city: data.city,
    stateCode: data.stateCode,
    stateSlug: data.stateSlug,
    zip: data.zip,
    moversHref: data.moversHref,
    countySlug: data.countySlug,
    countyName: data.countyName,
  } as ConfirmedPlace;
}

type FetchLike = (input: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  json: () => Promise<unknown>;
}>;

/**
 * Resolve prefill text to a confirmed place. ZIP codes are left to the place
 * input, which already confirms a complete ZIP on its own.
 */
export async function resolvePrefillPlace(
  text: string,
  fetchImpl: FetchLike,
  signal?: AbortSignal
): Promise<ConfirmedPlace | null> {
  const q = text.trim();
  if (!q || /^\d+$/.test(q)) return null;

  const state = statePlaceFromText(q);
  if (state) return state;

  const headers = { Accept: 'application/json' };
  const searchRes = await fetchImpl(`/api/place-search?q=${encodeURIComponent(q)}`, { signal, headers });
  if (!searchRes.ok) return null;
  const search = (await searchRes.json()) as { results?: PlaceSearchHit[] };
  const hit = exactCityHit(q, Array.isArray(search.results) ? search.results : []);
  if (!hit) return null;

  const params = new URLSearchParams({ city: hit.city, state: hit.stateCode });
  const resolveRes = await fetchImpl(`/api/place-resolve?${params}`, { signal, headers });
  if (!resolveRes.ok) return null;
  return placeFromResolve('city', (await resolveRes.json()) as PlaceResolveResult);
}
