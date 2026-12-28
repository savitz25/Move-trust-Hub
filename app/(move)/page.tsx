import type { Metadata } from 'next';
import { HomePage } from '@/components/home-page';

import { JsonLd } from '@/lib/seo/json-ld';
import { buildHomepageSchemaGraph } from '@/lib/seo/schemas';
import {
  HOMEPAGE_SEO_DESCRIPTION,
  HOMEPAGE_SEO_TITLE,
} from '@/lib/seo/destination-seo';
import {
  buildOpenGraph,
  buildTwitter,
  OG_IMAGE,
  SITE_NAME,
  SITE_URL,
} from '@/lib/seo/site-metadata';
import { absoluteDocumentTitle, formatDocumentTitle } from '@/lib/seo/document-title';

export const dynamic = 'force-static';
/** Revalidate static homepage chrome and navigation independently of the longer CDN max-age. */
export const revalidate = 300;

/** Trailing-slash policy: no trailing slash (canonical = https://www.movetrusthub.com). */
const HOMEPAGE_CANONICAL = SITE_URL.replace(/\/$/, '');
const HOMEPAGE_DOCUMENT_TITLE = formatDocumentTitle(HOMEPAGE_SEO_TITLE, SITE_NAME);
// The static share card still prints this line. SHARE-004A matches it in this file.
const HOMEPAGE_SHARE_ALT = 'Move Trust Hub — Independent Moving Research';

export const metadata: Metadata = {
  title: absoluteDocumentTitle(HOMEPAGE_SEO_TITLE, SITE_NAME),
  description: HOMEPAGE_SEO_DESCRIPTION,
  robots: { index: true, follow: true },
  openGraph: buildOpenGraph({
    title: HOMEPAGE_DOCUMENT_TITLE,
    description: HOMEPAGE_SEO_DESCRIPTION,
    url: HOMEPAGE_CANONICAL,
    images: [{ ...OG_IMAGE, alt: HOMEPAGE_SHARE_ALT }],
  }),
  twitter: buildTwitter({
    title: HOMEPAGE_DOCUMENT_TITLE,
    description: HOMEPAGE_SEO_DESCRIPTION,
  }),
  alternates: {
    canonical: HOMEPAGE_CANONICAL,
  },
};

export default function Page() {
  return (
    <>
      <JsonLd data={buildHomepageSchemaGraph()} />
      <HomePage />
    </>
  );
}
