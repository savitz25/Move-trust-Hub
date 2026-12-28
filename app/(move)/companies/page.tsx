import type { Metadata } from 'next';
import Link from 'next/link';
import { isDefaultBrowse } from '@/components/directory/directory-browse';
import { loadDirectoryFirstScreen } from '@/components/directory/directory-first-screen';
import { DirectoryLoader } from '@/components/directory/directory-loader';
import { loadDirectoryBrowsePage } from '@/components/directory/load-directory-browse-page';
import { InternalLinkHub } from '@/components/seo/internal-link-hub';
import { BrowseMoversByState, UnplacedMoverLinks } from '@/components/seo/mover-links';
import { ReviewHighlights } from '@/components/trust/review-highlights';
import { HowWeScorePanel } from '@/components/trust/how-we-score-panel';
import { VerificationTransparency } from '@/components/trust/verification-transparency';
import { TrustToolsBar } from '@/components/seo/trust-tools-bar';
import { directoryFiltersFromSearchParams } from '@/lib/directory/build-directory-api-query';
import { DIRECTORY_PAGE_SIZE } from '@/lib/directory/page-size';
import { queryDirectoryPage } from '@/lib/directory/query-directory-page';
import { buildCompaniesDirectorySchemaGraph } from '@/lib/seo/build-directory-list-schema';
import { JsonLd } from '@/lib/seo/json-ld';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';
import { parseDirectoryResearchQuery } from '@/lib/directory/parse-directory-research-query';
import { SHOW_STORED_GOOGLE_PLACES_CONTENT } from '@/lib/verification/third-party-content';
/**
 * ISR TTL for directory HTML — keep aligned with middleware, vercel.json,
 * and `unstable_cache` revalidate in companies / unified-directory queries.
 * Tag revalidation on publish still busts cache immediately.
 */
export const revalidate = 300;

const COMPANIES_TITLE = 'Compare FMCSA-Licensed Interstate Movers | Independent Directory';
const COMPANIES_DESCRIPTION =
  'Search FMCSA-licensed interstate movers with active operating authority. Optional sorts include attributable reviews, price, complaints, or years in business. Default order is name. Independent directory — no lead fees.';

/** Faceted/param URLs keep a clean canonical (/companies) and stay noindex to prevent index bloat. */
function directoryHasFacetParams(
  params: Record<string, string | string[] | undefined>
): boolean {
  const keys = Object.keys(params).filter((k) => {
    if (k === 'page' || k === 'from') return false;
    const v = params[k];
    if (v == null) return false;
    if (Array.isArray(v)) return v.some((x) => String(x).trim().length > 0);
    return String(v).trim().length > 0;
  });
  return keys.length > 0;
}

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const params = await searchParams;
  const faceted = directoryHasFacetParams(params);
  return buildMovePageMetadata({
    title: COMPANIES_TITLE,
    description: COMPANIES_DESCRIPTION,
    path: '/companies',
    // Always self-canonical to /companies; noindex when filters/query present.
    noIndex: faceted,
  });
}

export default async function CompaniesDirectoryPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const filters = directoryFiltersFromSearchParams(params);
  const originalSearch = Array.isArray(params.search) ? params.search[0] ?? '' : params.search ?? '';
  const queryPlan = parseDirectoryResearchQuery(originalSearch);
  const researchQuery = queryPlan.identityQuery.trim();
  const researchMode = originalSearch.trim().length > 0;
  // Task 009A.2: DB is default. engine=legacy only when hint allowed (rollback/debug).
  const engineRaw = params.engine;
  const engine = Array.isArray(engineRaw) ? engineRaw[0] : engineRaw;

  // Default browse lists shortlist-eligible movers with a USDOT. Search reaches every record.
  const browsePage =
    !researchMode && isDefaultBrowse(filters)
      ? await (directoryHasFacetParams(params)
          ? loadDirectoryBrowsePage({ cursor: 0, sort: filters.sort, engine })
          : loadDirectoryFirstScreen())
      : null;
  const firstPage = browsePage
    ? { companies: browsePage.companies, total: browsePage.companies.length }
    : await queryDirectoryPage({
        offset: 0,
        limit: DIRECTORY_PAGE_SIZE,
        filters,
        engine,
      });

  const directorySchema = buildCompaniesDirectorySchemaGraph(firstPage.companies, {
    limit: 24,
    total: firstPage.total,
  });

  return (
    <>
      <JsonLd data={directorySchema} />
      <div className="container mx-auto px-4 py-8">
        <div className="mb-8">
          <div className="uppercase tracking-[2px] text-xs text-primary font-semibold">
            {queryPlan.researchMode ? 'RESEARCH COHORT' : researchMode ? 'IDENTITY RESULTS' : 'COMPREHENSIVE DIRECTORY'}
          </div>
          <h1 className="text-4xl font-semibold tracking-tighter mt-1">
            {queryPlan.researchMode
              ? queryPlan.geography
                ? `Auto Transport research — ${queryPlan.geography.stateName} recorded headquarters`
                : 'Auto Transport research'
              : researchMode
              ? `Research results for “${researchQuery || originalSearch}”`
              : 'Compare FMCSA-Licensed Interstate Movers'}
          </h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            {queryPlan.researchMode
              ? queryPlan.locationIntent === 'SERVICE_TERRITORY' || queryPlan.locationIntent === 'ROUTE_OR_AVAILABILITY'
                ? 'MoveTrustHub can research source-backed Auto Transport identities and recorded company locations, but does not currently have source-backed service-territory or route-availability data. The results below are a neutral research cohort, not proof that a company serves the requested location or route.'
                : queryPlan.geography
                  ? `${queryPlan.geography.stateName} means the company’s recorded headquarters/address. It does not prove the company serves all of ${queryPlan.geography.stateName}. Results are source-backed identities in neutral order, not a ranking.`
                  : 'These are source-backed Auto Transport identities in neutral order, not a ranking. Carrier and broker are regulatory roles; a broker may arrange transport without physically hauling the vehicle.'
              : researchMode
              ? 'These are identity matches, not a ranking. Brand name is not the FMCSA legal entity. Headquarters is not service territory. If several operators share a name, use the legal name, city or USDOT on your paperwork.'
              : (
                <>
                  Your shortlist starts here. Search interstate movers licensed by the U.S. Department of
                  Transportation (FMCSA) for state-to-state moves — filter by Local Mover, coverage
                  (national / state / county), services, and price. Every profile includes{' '}
                  <Link href="/resources/fmcsa" className="text-primary underline underline-offset-2">
                    FMCSA licensing
                  </Link>{' '}
                  context and attributed customer reviews. This is a curated directory. See{' '}
                  <Link
                    href="/about/methodology#how-we-vet"
                    className="text-primary underline underline-offset-2"
                  >
                    How we check
                  </Link>
                  .
                </>
              )}
          </p>
        </div>

        <TrustToolsBar className="mb-8" />

        {researchMode ? null : <HowWeScorePanel className="mb-8" collapsible />}

        <DirectoryLoader
          initialCompanies={firstPage.companies}
          initialTotal={firstPage.total}
          initialNextCursor={browsePage?.nextCursor}
          pageSize={DIRECTORY_PAGE_SIZE}
        />

        <BrowseMoversByState className="mt-12" />
        <UnplacedMoverLinks />

        <VerificationTransparency className="mt-10" />

        {/* Its ratings and quotes are Google reviews copied into the site. */}
        {SHOW_STORED_GOOGLE_PLACES_CONTENT ? (
          <ReviewHighlights
            className="py-16 mt-8 border-t"
            compact
            title="Movers with attributed reviews"
            subtitle="Alphabetical sample of movers with an attributed on-site review. Not a score and not a ranking."
          />
        ) : null}

        <InternalLinkHub className="mt-12" />
      </div>
    </>
  );
}
