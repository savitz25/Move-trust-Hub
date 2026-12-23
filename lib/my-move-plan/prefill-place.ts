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

export type PrefillInspection =
  | { status: 'empty' }
  | { status: 'confirmed'; place: ConfirmedPlace }
  | { status: 'ambiguous'; query: string; matches: PlaceSearchHit[] }
  | { status: 'unmatched'; query: string };

/** City and state already named by the visitor, such as "Hoboken, NJ". */
function explicitCityState(text: string): { city: string; stateCode: string } | null {
  const parts = text.split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length !== 2) return null;
  const state = statePlaceFromText(parts[1]!);
  if (!parts[0] || !state) return null;
  return { city: parts[0]!, stateCode: state.stateCode };
}

function cityMatches(text: string, hits: PlaceSearchHit[]): PlaceSearchHit[] {
  const q = normalize(text);
  if (!q) return [];
  const [cityPart, statePart] = q.split(',').map((part) => part.trim());
  return hits.filter((hit) => {
    if (normalize(hit.label) === q) return true;
    if (normalize(hit.city) !== cityPart) return false;
    if (!statePart) return true;
    return hit.stateCode.toLowerCase() === statePart || normalize(hit.stateName) === statePart;
  });
}

/**
 * Resolve prefill text to a confirmed place. ZIP codes are left to the place
 * input, which already confirms a complete ZIP on its own.
 */
export async function resolvePrefillPlace(
  text: string,
  fetchImpl: FetchLike,
  signal?: AbortSignal
): Promise<ConfirmedPlace | null> {
  const inspected = await inspectPrefillPlace(text, fetchImpl, signal);
  return inspected.status === 'confirmed' ? inspected.place : null;
}

/**
 * Inspect prefill text without guessing a state. Ambiguous city names stay
 * unresolved so the visitor can pick City, State.
 */
export async function inspectPrefillPlace(
  text: string,
  fetchImpl: FetchLike,
  signal?: AbortSignal
): Promise<PrefillInspection> {
  const q = text.trim();
  if (!q || /^\d+$/.test(q)) return { status: 'empty' };

  const state = statePlaceFromText(q);
  if (state) return { status: 'confirmed', place: state };

  const headers = { Accept: 'application/json' };
  // A named state is not a guess. Resolve it even when city search has no hit.
  const named = explicitCityState(q);
  if (named) {
    const params = new URLSearchParams({ city: named.city, state: named.stateCode });
    const resolveRes = await fetchImpl(`/api/place-resolve?${params}`, { signal, headers });
    if (resolveRes.ok) {
      return {
        status: 'confirmed',
        place: placeFromResolve('city', (await resolveRes.json()) as PlaceResolveResult),
      };
    }
  }

  const searchRes = await fetchImpl(`/api/place-search?q=${encodeURIComponent(q)}`, { signal, headers });
  if (!searchRes.ok) return { status: 'unmatched', query: q };
  const search = (await searchRes.json()) as { results?: PlaceSearchHit[] };
  const hits = Array.isArray(search.results) ? search.results : [];
  const matches = cityMatches(q, hits);
  const hit = exactCityHit(q, hits);
  if (!hit) {
    if (matches.length > 1) return { status: 'ambiguous', query: q, matches };
    return { status: 'unmatched', query: q };
  }

  const params = new URLSearchParams({ city: hit.city, state: hit.stateCode });
  const resolveRes = await fetchImpl(`/api/place-resolve?${params}`, { signal, headers });
  if (!resolveRes.ok) return { status: 'unmatched', query: q };
  return {
    status: 'confirmed',
    place: placeFromResolve('city', (await resolveRes.json()) as PlaceResolveResult),
  };
}

export function continueBlockedReason(input: {
  fromText: string;
  toText: string;
  fromPlace: ConfirmedPlace | null;
  toPlace: ConfirmedPlace | null;
  fromInspect?: PrefillInspection | null;
  toInspect?: PrefillInspection | null;
}): string | null {
  if (!input.fromPlace && input.fromText.trim()) {
    if (input.fromInspect?.status === 'ambiguous') {
      return 'Pick a city and state to continue. Moving from still needs it.';
    }
    if (input.fromInspect?.status === 'unmatched') {
      return 'Pick a city and state to continue. Moving from still needs it.';
    }
    return 'Pick a city and state to continue. Moving from still needs it.';
  }
  if (!input.fromPlace) {
    return 'Pick a city and state to continue. Moving from still needs it.';
  }
  if (input.toText.trim() && !input.toPlace) {
    return 'Moving to still needs a city and state. Destination is optional.';
  }
  return null;
}
