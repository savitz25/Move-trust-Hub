/**
 * Live public-name lookups for device-saved movers on /my-move.
 * A slug looked up once keeps its answer (a name, or null when no live listing confirmed it),
 * so removing one saved mover does not send the rest back to "checking" while the list refetches.
 */

export type LiveNameCache = Readonly<Record<string, string | null>>;

export type LiveNameView = {
  names: Record<string, string>;
  /** Slugs not yet looked up. */
  missing: string[];
};

export function liveNameView(slugs: readonly string[], cache: LiveNameCache): LiveNameView {
  const names: Record<string, string> = {};
  const missing: string[] = [];
  for (const slug of slugs) {
    if (!Object.prototype.hasOwnProperty.call(cache, slug)) {
      missing.push(slug);
      continue;
    }
    const name = cache[slug];
    if (name) names[slug] = name;
  }
  return { names, missing };
}

/** Record a finished lookup: found slugs keep their name, the rest are marked unconfirmed. */
export function recordLiveNames(
  cache: LiveNameCache,
  requested: readonly string[],
  found: Readonly<Record<string, string>>
): Record<string, string | null> {
  const next: Record<string, string | null> = { ...cache };
  for (const slug of requested) next[slug] = found[slug] ?? null;
  return next;
}
