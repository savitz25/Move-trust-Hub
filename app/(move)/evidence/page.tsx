import type { Metadata } from 'next';
import Link from 'next/link';
import { HomeIntelEvents } from '@/components/home/home-intel-events';
import {
  HomeSourcesSection,
  MoveNationalIntelligence,
} from '@/components/intelligence/MoveNationalIntelligence';
import { MoveEvidenceShowcase } from '@/components/intelligence/MoveEvidenceShowcase';
import { LocalMoversMapLoader } from '@/components/map/local-movers-map-loader';
import { getFloridaRegistrationCounts } from '@/lib/intelligence/florida-registration-counts-cached';
import { getMoveHomeIntelligenceSnapshot } from '@/lib/intelligence/home-snapshot';
import { absoluteDocumentTitle, formatDocumentTitle } from '@/lib/seo/document-title';
import { JsonLd } from '@/lib/seo/json-ld';
import {
  buildOpenGraph,
  buildTwitter,
  SITE_NAME,
  SITE_URL,
} from '@/lib/seo/site-metadata';

export const dynamic = 'force-static';
export const revalidate = 300;

const EVIDENCE_CANONICAL = `${SITE_URL.replace(/\/$/, '')}/evidence`;
const EVIDENCE_DOCUMENT_TITLE = formatDocumentTitle('Evidence inventory', SITE_NAME);
const EVIDENCE_DESCRIPTION =
  'Published moving research inventory: official records, state authority pages, and the measures behind them. Not a ranking.';

export const metadata: Metadata = {
  title: absoluteDocumentTitle('Evidence inventory', SITE_NAME),
  description: EVIDENCE_DESCRIPTION,
  robots: { index: true, follow: true },
  openGraph: buildOpenGraph({
    title: EVIDENCE_DOCUMENT_TITLE,
    description: EVIDENCE_DESCRIPTION,
    url: EVIDENCE_CANONICAL,
  }),
  twitter: buildTwitter({
    title: EVIDENCE_DOCUMENT_TITLE,
    description: EVIDENCE_DESCRIPTION,
  }),
  alternates: {
    canonical: EVIDENCE_CANONICAL,
  },
};

export default async function EvidencePage() {
  const [payload, floridaCounts] = await Promise.all([
    getMoveHomeIntelligenceSnapshot(),
    getFloridaRegistrationCounts(),
  ]);
  return (
    <div className="flex flex-col">
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'CollectionPage',
              '@id': `${EVIDENCE_CANONICAL}#page`,
              name: 'Evidence inventory',
              description: EVIDENCE_DESCRIPTION,
              url: EVIDENCE_CANONICAL,
              isPartOf: { '@id': `${SITE_URL}/#website` },
              about: { '@id': `${SITE_URL}/#organization` },
            },
            {
              '@type': 'BreadcrumbList',
              '@id': `${EVIDENCE_CANONICAL}#breadcrumb`,
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
                { '@type': 'ListItem', position: 2, name: 'Evidence inventory', item: EVIDENCE_CANONICAL },
              ],
            },
          ],
        }}
      />
      <HomeIntelEvents />
      <section className="move-section border-b border-border/60">
        <div className="move-section-inner">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            Move Trust Hub
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[#0A2540] sm:text-4xl">
            Evidence inventory
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            State pages, published measures, and source notes live on this page.
          </p>
        </div>
      </section>
      <MoveEvidenceShowcase floridaCounts={floridaCounts} />
      <MoveNationalIntelligence payload={payload} floridaCounts={floridaCounts} />
      <div id="explore-states" className="scroll-mt-24">
        <div className="move-section-inner pt-10">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            Explore the moving market
          </p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#0A2540] sm:text-4xl">
            Explore moving research by state
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            Color on the map is a landing-page marker, not quality, ranking, or safety.
            Headquarters is not service territory.
          </p>
        </div>
        <LocalMoversMapLoader />
      </div>
      <HomeSourcesSection payload={payload} />
      <p className="mx-auto max-w-6xl px-4 pb-8 sm:px-6">
        <Link prefetch={false} href="/states" className="underline underline-offset-4">
          All states →
        </Link>
      </p>
    </div>
  );
}
