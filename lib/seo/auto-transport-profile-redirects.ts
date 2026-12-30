/**
 * MOVE-GOOGLE-SEO-RECOVERY-001 item 7: /auto-transport/{slug} pages that duplicate a
 * /companies/{slug} profile for the same business redirect permanently to that profile.
 * Only identity-verified pairs are listed: both pages show the same USDOT.
 *
 * Destinations were checked on production (2026-12-29, base 3b444137): each /companies page
 * returned 200 with the same business name. `usdot` is the identifier the auto-transport
 * listing and the destination profile both show.
 *
 * Deferred, not redirected: nexus-auto-transport, roadrunner-auto-transport, uship and
 * mercury-auto-transport. Their listings carry no USDOT, so the match is by name only. The redirect changes no indexing rule: the destination keeps
 * its own profile index decision, and these URLs leave the sitemap.
 *
 * Dependency-free so next.config.ts can import it.
 */
export type AutoTransportProfileRedirect = {
  slug: string;
  name: string;
  usdot: string;
};

export const AUTO_TRANSPORT_PROFILE_REDIRECTS: readonly AutoTransportProfileRedirect[] = [
  { slug: 'montway-auto-transport', name: 'Montway Auto Transport', usdot: '2239816' },
  { slug: 'amerifreight-auto-transport', name: 'AmeriFreight Auto Transport', usdot: '2238770' },
  { slug: 'sherpa-auto-transport', name: 'Sherpa Auto Transport', usdot: '4085166' },
  { slug: 'sgt-auto-transport', name: 'SGT Auto Transport', usdot: '2521690' },
  { slug: 'easy-auto-ship', name: 'Easy Auto Ship', usdot: '3149259' },
  { slug: 'ship-a-car-direct', name: 'Ship A Car Direct', usdot: '2241272' },
  { slug: 'reliable-carriers', name: 'Reliable Carriers', usdot: '242599' },
  { slug: 'intercity-lines', name: 'Intercity Lines', usdot: '223672' },
];

const REDIRECTED = new Set(AUTO_TRANSPORT_PROFILE_REDIRECTS.map((row) => row.slug));

/**
 * Deferred name-only matches. Their pages returned HTTP 500 in production; they are not
 * redirected (no verified identity) and not listed. The route answers 404, noindex, instead.
 */
export const UNRESOLVED_AUTO_TRANSPORT_SLUGS: readonly string[] = [
  'mercury-auto-transport',
  'nexus-auto-transport',
  'roadrunner-auto-transport',
  'uship',
];

const UNRESOLVED = new Set(UNRESOLVED_AUTO_TRANSPORT_SLUGS);

export function isUnresolvedAutoTransportSlug(slug: string | null | undefined): boolean {
  return UNRESOLVED.has((slug || '').trim().toLowerCase());
}

export function isRedirectedAutoTransportSlug(slug: string | null | undefined): boolean {
  return REDIRECTED.has((slug || '').trim().toLowerCase());
}

/** Link straight to the profile for a redirected duplicate, so no internal link redirects. */
export function autoTransportProfileHref(slug: string): string {
  return isRedirectedAutoTransportSlug(slug) ? `/companies/${slug}` : `/auto-transport/${slug}`;
}

export function autoTransportProfileRedirects() {
  return AUTO_TRANSPORT_PROFILE_REDIRECTS.map((row) => ({
    source: `/auto-transport/${row.slug}`,
    destination: `/companies/${row.slug}`,
    permanent: true,
  }));
}
