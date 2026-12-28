import type { Metadata } from 'next';
import {
  evaluateCountyIndexability,
  type CountyIndexDecision,
} from '@/lib/local-movers/county-indexability';
import { basedMoversPhrase, buildCountyPageTitle } from '@/lib/local-movers/county-display-copy';
import { buildCountyLabel } from '@/lib/local-movers/schema-helpers';
import { getCountyIntelligencePack } from '@/lib/local-movers/county-intelligence/registry';
import type { LocalCounty, LocalMover } from '@/lib/local-movers/types';
import {
  buildCountyDescription,
  buildStateDescription,
  buildStateTitle,
  getSeoYear,
} from '@/lib/local-movers/county-seo';
import {
  SITE_URL,
  buildOpenGraph,
  buildTwitter,
} from '@/lib/seo/site-metadata';
import { shareRouteOgImage } from '@/lib/seo/share-hub';
import { absoluteDocumentTitle, formatDocumentTitle } from '@/lib/seo/document-title';
import { listedCountyMovers } from '@/lib/seo/unique-local-movers';

export function buildCountyPageMetadata(
  county: LocalCounty,
  stateName: string,
  movers: LocalMover[],
  path: string,
  indexDecision?: CountyIndexDecision,
  /** Movers based in the county. Used in the copy only when the page has no mover card. */
  basedMoverCount = 0
): Metadata {
  const intelligence = getCountyIntelligencePack(county.stateSlug, county.slug);
  const title = intelligence?.h1
    ? `${intelligence.h1} | ${getSeoYear()}`
    : buildCountyPageTitle(county, getSeoYear());
  // Index counts can stay above zero after carriers are removed from the list.
  const listedCount = listedCountyMovers(movers, county).length;
  const descriptionFinal = intelligence
    ? listedCount === 0
      ? `Moving in ${county.name} County, ${stateName}? Zone-by-zone access tips, cost drivers, seasonal timing, and parking/COI notes — the ${intelligence.hubTitle}. ${basedMoverCount > 0 ? `${basedMoversPhrase(buildCountyLabel(county), basedMoverCount)}.` : 'No movers are listed for this county.'}`
      : `Moving in ${county.name} County, ${stateName}? Zone-by-zone access tips, cost drivers, seasonal timing, parking/COI notes, and ${movers.length || 'verified'} movers — the ${intelligence.hubTitle}.`
    : buildCountyDescription(county, stateName, listedCount === 0 ? 0 : movers.length, basedMoverCount);
  const url = `${SITE_URL}${path}`;
  const documentTitle = formatDocumentTitle(title);
  const resolvedIndexDecision =
    indexDecision ?? evaluateCountyIndexability(county.stateSlug, county.slug);
  const shouldIndex = resolvedIndexDecision.tier === 'index';
  const images = [
    shareRouteOgImage(path, `${county.name}, ${stateName} moving research on MoveTrustHub`),
  ];
  return {
    title: absoluteDocumentTitle(title),
    description: descriptionFinal,
    alternates: { canonical: url },
    openGraph: buildOpenGraph({
      title: documentTitle,
      description: descriptionFinal,
      url,
      images,
    }),
    twitter: buildTwitter({
      title: documentTitle,
      description: descriptionFinal,
      images,
    }),
    robots: shouldIndex
      ? { index: true, follow: true }
      : { index: false, follow: true },
    category: 'Local Moving Services',
  };
}

export function buildStatePageMetadata(
  stateName: string,
  _stateCode: string,
  countyCount: number,
  path: string
): Metadata {
  const title = buildStateTitle(stateName, countyCount);
  const description = buildStateDescription(stateName, countyCount);
  const url = `${SITE_URL}${path}`;
  const documentTitle = formatDocumentTitle(title);
  const images = [shareRouteOgImage(path, `${stateName} moving research on MoveTrustHub`)];
  return {
    title: absoluteDocumentTitle(title),
    description,
    alternates: { canonical: url },
    openGraph: buildOpenGraph({
      title: documentTitle,
      description,
      url,
      images,
    }),
    twitter: buildTwitter({ title: documentTitle, description, images }),
    robots: { index: true, follow: true },
    category: 'Local Moving Services',
  };
}

export function buildHubPageMetadata(): Metadata {
  const title = 'Local Movers by State & County — Find Listed Movers Near You 2026';
  const description =
    'Browse 3,100+ county-level local mover guides across all 50 states. FMCSA licensing, ratings, cost estimates, and moving tips. Compare movers in our independent directory.';
  const path = '/local-movers';
  const url = `${SITE_URL}${path}`;
  const documentTitle = formatDocumentTitle(title);

  return {
    title: absoluteDocumentTitle(title),
    description,
    alternates: { canonical: url },
    openGraph: buildOpenGraph({ title: documentTitle, description, url }),
    twitter: buildTwitter({ title: documentTitle, description }),
    robots: { index: true, follow: true },
    category: 'Local Moving Services',
  };
}

export { buildCountyPageH1 as buildCountyH1 } from '@/lib/local-movers/county-display-copy';
