import type { Metadata } from 'next';
import Link from 'next/link';
import { CompareLoader } from '@/components/compare/compare-loader';
import { parameterUrlRobots } from '@/components/seo/mover-link-rules';
import {
  ResearchNextSteps,
  type ResearchNextLink,
} from '@/components/research/research-next-steps';
import { getCompareFirstScreen } from '@/lib/compare/first-screen';
import { CATALOG_UNAVAILABLE_MESSAGE } from '@/lib/companies/seed-data-mode';
import { stripPublicReputationScore } from '@/lib/directory/public-company-payload';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';
import { JsonLd } from '@/lib/seo/json-ld';
import { SITE_URL } from '@/lib/seo/site-metadata';

const COMPARE_NEXT: ResearchNextLink[] = [
  {
    href: '/verify-dot',
    label: 'Verify USDOT numbers from your shortlist',
    description: 'Confirm authority and jump to official FMCSA SAFER records.',
    icon: 'verify',
  },
  {
    href: '/companies',
    label: 'Open full mover profiles',
    description: 'Inspect licensing, coverage, and review source separation.',
    icon: 'directory',
  },
  {
    href: '/my-move',
    label: 'Save comparisons in My Move',
    description: 'Keep shortlists and notes in your research workspace.',
    icon: 'my-move',
  },
  {
    href: '/moving-calculator',
    label: 'Estimate volume for fair quotes',
    description: 'Share the same inventory with every carrier you contact.',
    icon: 'calculator',
  },
];

// Dynamic so compare can hydrate the same live catalog as profiles (not a stale SSG snapshot).
export const dynamic = 'force-dynamic';
export const revalidate = 60;

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** `?add=` URLs keep the /compare canonical and are noindex,follow. */
export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  return buildMovePageMetadata({
    title: 'Compare Movers Side-by-Side',
    description:
      'Select up to 4 interstate moving companies and compare FMCSA authority, attributed reviews, pricing, licensing, services, and complaint records in one table. No proprietary score.',
    path: '/compare',
    ...parameterUrlRobots(await searchParams),
  });
}

export default async function ComparePage() {
  const firstScreen = await getCompareFirstScreen();
  const featured =
    firstScreen.status === 'ok' ? firstScreen.companies.map(stripPublicReputationScore) : [];

  return (
    <div className="container mx-auto px-4 py-8">
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebApplication',
          name: 'Move Trust Hub Compare',
          applicationCategory: 'UtilitiesApplication',
          operatingSystem: 'Web',
          url: `${SITE_URL}/compare`,
          description:
            'Side-by-side research comparison of up to four interstate moving companies. Not a ranking and not a score.',
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
          provider: { '@id': `${SITE_URL}/#organization` },
        }}
      />
      <h1 className="text-4xl font-semibold tracking-tight mb-1">Compare Movers</h1>
      <p className="text-muted-foreground mb-4 max-w-2xl">
        Select up to four companies from the{' '}
        <Link href="/companies" className="text-primary underline underline-offset-2">
          mover directory
        </Link>
        . Compare{' '}
        <Link href="/resources/fmcsa" className="text-primary underline underline-offset-2">
          FMCSA authority
        </Link>
        , attributed reviews, and licensing side-by-side. No proprietary score. Also explore{' '}
        <Link href="/local-movers" className="text-primary underline underline-offset-2">
          local movers by county
        </Link>
        ,{' '}
        <Link href="/verify-dot" className="text-primary underline underline-offset-2">
          verify a DOT number
        </Link>
        , or estimate volume with the{' '}
        <Link href="/moving-calculator" className="text-primary underline underline-offset-2">
          free moving calculator
        </Link>
        , or read the{' '}
        <Link href="/about/methodology" className="text-primary underline underline-offset-2">
          Trust Center methodology
        </Link>
        .
      </p>

      {/* Server-rendered discovery list — indexable without client JS */}
      {firstScreen.status === 'unavailable' ? (
        <p
          role="status"
          data-catalog-status="unavailable"
          className="mb-8 rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-900"
        >
          {CATALOG_UNAVAILABLE_MESSAGE}
        </p>
      ) : null}

      {featured.length > 0 ? (
        <section className="mb-8 rounded-xl border bg-muted/20 p-5" aria-labelledby="compare-featured-heading">
          <h2 id="compare-featured-heading" className="text-lg font-semibold tracking-tight mb-2">
            Movers you can compare
          </h2>
          <p className="text-sm text-muted-foreground mb-3 max-w-2xl">
            Listed A to Z. Open any profile, or use the table below to compare up to four carriers
            on licensing, attributed reviews, and pricing. This list is not a quality ranking.
          </p>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-sm">
            {featured.map((company) => (
              <li key={company.id}>
                <Link
                  href={`/companies/${company.slug}`}
                  className="text-primary underline-offset-2 hover:underline font-medium"
                >
                  {company.name}
                </Link>
                <span className="text-muted-foreground">
                  {company.usdotNumber ? ` · USDOT ${company.usdotNumber}` : ' · USDOT not on file'}
                  {company.fmcsaLastChecked
                    ? ` · authority checked ${company.fmcsaLastChecked.slice(0, 10)}`
                    : ' · authority as-of date not on file'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Featured subset only — compare hydrates selected slugs via /api/compare/companies. */}
      <CompareLoader allCompanies={featured} />

      <ResearchNextSteps
        className="mt-10"
        title="After you compare"
        subtitle="Next independent research steps — not a lead form. No paid placements."
        links={COMPARE_NEXT}
      />
    </div>
  );
}
