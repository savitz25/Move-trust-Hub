import { KNOWN_CITY_STATE } from '@/lib/directory/parse-directory-research-query';
import { getCountyPath, getStatePath } from '@/lib/local-movers/paths';
import { localStates } from '@/lib/local-movers/states';
import {
  parsePlaceQuery,
  searchUsPlaces,
} from '@/lib/geo/search-us-places';
import type { PlaceSearchHit } from '@/lib/geo/us-place-types';
import { normalizePlaceQuery } from '@/lib/geo/us-place-index';

/**
 * Locality reading for /ask. Uses the same offline US place index as My Move
 * (`searchUsPlaces`), without importing My Move identity or plan-sync code.
 */

export type AskLocalityChoice = {
  label: string;
  href: string;
  city: string;
  stateCode: string;
};

export type AskLocality =
  | { kind: 'none' }
  | { kind: 'near_me' }
  | { kind: 'zip'; zip: string }
  | { kind: 'choose'; placeText: string; options: AskLocalityChoice[] }
  | {
      kind: 'place';
      hit: PlaceSearchHit;
      assumed: boolean;
      reversed: boolean;
      countyHref: string;
      countyLabel: string;
      also: AskLocalityChoice[];
      nameSearchHref: string | null;
      nameSearchLabel: string | null;
    };

const STATE_TOKENS = new Set(
  localStates.flatMap((state) => [
    state.name.toLowerCase(),
    state.code.toLowerCase(),
    state.slug,
  ]),
);

const FORWARD =
  /^(?:(?:find|show|research|i need|local)\s+)*(?:movers?|moving companies)\s+(?:in|near|around|within)\s+(.+)$/i;
const NEAR_ME =
  /^(?:(?:find|show|research|i need|local)\s+)*(?:movers?|moving companies)\s+(?:near|around|by)\s+me$/i;
const REVERSED = /^(.+?)\s+(?:movers?|moving companies)$/i;

function tidy(value: string): string {
  return value
    .trim()
    .replace(/[?!.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isRoute(text: string): boolean {
  return /\bmov(?:e|ing)\s+from\b/i.test(text) || /\bfrom\b.+\bto\b/i.test(text);
}

function isStateOnly(place: string): boolean {
  const normalized = normalizePlaceQuery(place);
  if (!normalized) return false;
  if (STATE_TOKENS.has(normalized) || STATE_TOKENS.has(normalized.replace(/\s+/g, '-'))) {
    return true;
  }
  const parsed = parsePlaceQuery(place);
  return !parsed.cityPart && Boolean(parsed.stateCode);
}

function askHref(label: string): string {
  return `/ask?q=${encodeURIComponent(`movers in ${label}`)}`;
}

function toChoice(hit: PlaceSearchHit): AskLocalityChoice {
  return {
    label: hit.label,
    href: askHref(hit.label),
    city: hit.city,
    stateCode: hit.stateCode,
  };
}

function countyHrefFor(hit: PlaceSearchHit): string {
  return hit.countySlug
    ? getCountyPath(hit.stateSlug, hit.countySlug)
    : getStatePath(hit.stateSlug);
}

function countyLabelFor(hit: PlaceSearchHit): string {
  if (hit.countyName) return `All movers in ${hit.countyName} County, ${hit.stateCode}`;
  return `All movers in ${hit.stateName}`;
}

function resolvePlaceText(
  placeText: string,
  reversed: boolean,
  original: string,
): AskLocality {
  const place = tidy(placeText);
  if (!place || isStateOnly(place)) return { kind: 'none' };
  if (/^\d{5}$/.test(place)) return { kind: 'zip', zip: place };
  if (/^(?:me|near me|here)$/i.test(place)) return { kind: 'near_me' };

  const exact = searchUsPlaces(place, { limit: 50 }).filter((hit) => hit.score === 100);
  if (!exact.length) return { kind: 'none' };

  const parsed = parsePlaceQuery(place);
  const known = parsed.stateCode
    ? undefined
    : KNOWN_CITY_STATE[normalizePlaceQuery(parsed.cityPart)];
  const assumedHit = known
    ? exact.find(
        (hit) =>
          hit.stateCode === known.stateCode &&
          normalizePlaceQuery(hit.city) === normalizePlaceQuery(known.city),
      )
    : undefined;

  if (exact.length > 1 && !assumedHit) {
    return { kind: 'choose', placeText: place, options: exact.map(toChoice) };
  }

  const hit = assumedHit ?? exact[0]!;
  const also = exact.filter((row) => row !== hit).map(toChoice);
  const phrase = tidy(original);
  return {
    kind: 'place',
    hit,
    assumed: Boolean(assumedHit && exact.length > 1),
    reversed,
    countyHref: countyHrefFor(hit),
    countyLabel: countyLabelFor(hit),
    also,
    nameSearchHref: reversed
      ? `/ask?q=${encodeURIComponent(`company named ${phrase}`)}`
      : null,
    nameSearchLabel: reversed ? phrase : null,
  };
}

export function classifyAskLocality(raw: string): AskLocality {
  const text = tidy(raw);
  if (!text || isRoute(text) || /["\u201c\u201d]/.test(text)) return { kind: 'none' };
  if (/^(?:company named|find|check|verify|research|who is)\s+/i.test(text)) {
    return { kind: 'none' };
  }
  if (NEAR_ME.test(text)) return { kind: 'near_me' };

  const forward = text.match(FORWARD);
  if (forward?.[1]) return resolvePlaceText(forward[1], false, text);

  const reversed = text.match(REVERSED);
  if (reversed?.[1]) return resolvePlaceText(reversed[1], true, text);

  return { kind: 'none' };
}
