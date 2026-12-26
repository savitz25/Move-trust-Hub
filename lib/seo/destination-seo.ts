import type { Metadata } from 'next';
import type { CityHubContent } from '@/lib/destinations/types';
import { neutralizeRankingCopy } from '@/lib/destinations/neutralize-ranking-copy';
import { SITE_URL, buildOpenGraph, buildTwitter } from '@/lib/seo/site-metadata';
import { absoluteDocumentTitle, formatDocumentTitle } from '@/lib/seo/document-title';

/** Destinations index — high-intent inbound hub landing */
export const DESTINATIONS_INDEX_TITLE =
  'Popular Moving Destinations (2026) — City Guides, Costs & Listed Movers';
export const DESTINATIONS_INDEX_DESCRIPTION =
  'Explore 480+ inbound moving guides for Myrtle Beach, South Florida, Texas, Arizona, and fast-growing relocation markets. Compare FMCSA-verified movers, estimate costs with our free calculator, and research carriers in our independent directory — no lead fees.';

/** Refined homepage meta — brand suffix applied via formatDocumentTitle / absoluteDocumentTitle */
export const HOMEPAGE_SEO_TITLE =
  'Moving Company Research, FMCSA Authority & Moving Intelligence';
export const HOMEPAGE_SEO_DESCRIPTION =
  'Research moving companies through USDOT and MC identity, FMCSA authority, state mover registrations, regulatory evidence, complaints, safety records, and consumer moving rules. No ranking or marketplace.';

export function buildCityHubMetadata(content: CityHubContent): Metadata {
  const canonical = `${SITE_URL}${content.seo.canonicalPath}`;
  const title = neutralizeRankingCopy(content.seo.title);
  const description = neutralizeRankingCopy(content.seo.description);
  const documentTitle = formatDocumentTitle(title);

  return {
    title: absoluteDocumentTitle(title),
    description,
    alternates: { canonical },
    openGraph: {
      ...buildOpenGraph({
        title: documentTitle,
        description,
        url: canonical,
      }),
      images: [
        {
          url: content.seo.ogImagePath,
          width: 1200,
          height: 630,
          alt: neutralizeRankingCopy(content.seo.ogImageAlt),
        },
      ],
    },
    twitter: buildTwitter({
      title: documentTitle,
      description,
    }),
    robots: { index: true, follow: true },
    category: 'Moving Destination Guides',
  };
}

export function buildDestinationsIndexMetadata(): Metadata {
  const canonical = `${SITE_URL}/moving-to`;
  const documentTitle = formatDocumentTitle(DESTINATIONS_INDEX_TITLE);

  return {
    title: absoluteDocumentTitle(DESTINATIONS_INDEX_TITLE),
    description: DESTINATIONS_INDEX_DESCRIPTION,
    alternates: { canonical },
    openGraph: buildOpenGraph({
      title: documentTitle,
      description: DESTINATIONS_INDEX_DESCRIPTION,
      url: canonical,
    }),
    twitter: buildTwitter({
      title: documentTitle,
      description: DESTINATIONS_INDEX_DESCRIPTION,
    }),
    robots: { index: true, follow: true },
    category: 'Moving Destination Guides',
  };
}
