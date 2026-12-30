import { STATEWIDE_ROUTES } from '@/lib/seo/statewide-routes';
import { MetadataRoute } from 'next';
import { createClient } from '@supabase/supabase-js';
import { getAllAutoTransportCompanies } from '@/lib/data-server';
import { projectCompanyAssociation } from '@/lib/fmcsa/association-integrity';
import { mapCompanyRow } from '@/lib/supabase/queries/companies';
import { COMPANIES_LIST_PAGE_SIZE } from '@/lib/supabase/company-list-paging';
import { getSupabaseAnonKey, getSupabaseUrl } from '@/lib/supabase/config';
import type { Company } from '@/types';
import { getPublishedCityHubSlugs } from '@/lib/destinations/content';
import {
  getClusterParentMarkets,
  getMarketBySlug,
  getMarketPath,
} from '@/lib/destinations/markets';
import { destinationGuides } from '@/lib/resources/destination-guides';
import { guides } from '@/lib/resources/guides';
import { routeGuides } from '@/lib/resources/routes';
import { getExtendedRouteSlugs } from '@/lib/resources/routes/content';
import {
  CITY_HUBS_CONTENT_UPDATED,
} from '@/lib/seo/content-dates';
import { consumerSitemapLastModified } from '@/lib/seo/consumer-sitemap-lastmod';
import {
  getCityHubSitemapPriority,
  getRouteGuideSitemapPriority,
} from '@/lib/seo/sitemap-priority';
import { isSeoIndexableCompany } from '@/lib/provider/publication';
import { evaluateCityHubIndexability } from '@/lib/seo/city-indexability';
import { isIndexDeskNoindexCityHub } from '@/lib/seo/moving-to-index-desk';
import { isSitemapExcludedHoldProfile } from '@/lib/seo/sitemap-hold-profiles';
import { isIdentityHeldCompany } from '@/lib/verification/identity-hold';
import {
  isRedirectedAutoTransportSlug,
  isUnresolvedAutoTransportSlug,
} from '@/lib/seo/auto-transport-profile-redirects';
import { readProfileSitemapRows, type ProfileSitemapPage } from '@/lib/seo/profile-sitemap-rows';
import { seedDataEnabled } from '@/lib/companies/seed-data-mode';

const SITE = 'https://www.movetrusthub.com';

/** High-intent corridor guides — elevated sitemap priority */
const PRIORITY_ROUTE_SLUGS = new Set([
  'california-to-texas',
  'california-to-florida',
  'california-to-arizona',
  'california-to-new-york',
  'new-york-to-texas',
  'new-york-to-florida',
  'new-york-to-myrtle-beach',
  'florida-to-new-york',
  'new-jersey-to-florida',
  'new-jersey-to-texas',
  'pennsylvania-to-florida',
  'massachusetts-to-florida',
  'illinois-to-texas',
  'texas-to-california',
  'east-coast-to-west-coast',
  'los-angeles-to-dallas-fort-worth',
  'san-francisco-to-austin',
  'san-diego-to-houston',
]);

// Next prerenders this metadata route during `next build`. The company
// read can hang on Supabase and fail the deploy. Same URLs are built
// on request. Profiles stay in this sitemap: generateSitemaps on this
// route exhausted the preview build's memory.
// The full directory cache is about 22MB, over the 2MB data-cache limit, so
// profile URLs are read page by page and not cached.
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [pages, profiles] = await Promise.all([pageSitemap(), profileSitemap()]);
  return [...pages, ...profiles];
}

const PROFILE_SITEMAP_COLUMNS = [
  'id',
  'slug',
  'name',
  'headquarters',
  'usdot_number',
  'mc_number',
  'fmcsa_legal_name',
  'fmcsa_safety_rating',
  'fmcsa_last_checked',
  'authority_active',
  'out_of_service',
  'entity_type',
  'fmcsa_raw',
  'services',
  'service_scope',
  'coverage_counties',
  'last_updated',
  'publication_state',
  'indexable',
  'data_hash',
].join(', ');

async function loadProfileSitemapCompanies(): Promise<Company[]> {
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();
  // No database configured: list no profiles only in explicit seed mode (local development,
  // tests). Anywhere else a missing configuration fails the request, never a 200 without them.
  if (!url || !anonKey) {
    if (seedDataEnabled()) return [];
    throw new Error('profile sitemap: no database configured');
  }
  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const rows = await readProfileSitemapRows(
    (from, to) =>
      supabase
        .from('companies')
        .select(PROFILE_SITEMAP_COLUMNS)
        .order('id', { ascending: true })
        .range(from, to) as unknown as PromiseLike<ProfileSitemapPage>,
    COMPANIES_LIST_PAGE_SIZE
  );
  return rows.map((row) => projectCompanyAssociation(mapCompanyRow(row)));
}

async function profileSitemap(): Promise<MetadataRoute.Sitemap> {
  const { profileSitemapCompanies } = await import('@/lib/seo/profile-index-policy');
  // A failed read fails the request (HTTP 500). A 200 sitemap with no profiles would tell
  // search engines the profile URLs are gone; after a 500 they keep the last good copy.
  const companies = await loadProfileSitemapCompanies();
  return profileSitemapCompanies(
    companies.filter(
      (company) => !isSitemapExcludedHoldProfile(company.slug) && !isIdentityHeldCompany(company)
    ),
  ).map((company) => {
    const lastModified = company.lastUpdated ? new Date(company.lastUpdated) : null;
    const page = {
      url: `${SITE}/companies/${company.slug}`,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    };
    if (!lastModified || Number.isNaN(lastModified.getTime())) return page;
    return { ...page, lastModified };
  });
}

async function pageSitemap(): Promise<MetadataRoute.Sitemap> {
  const extendedRouteSlugs = new Set(getExtendedRouteSlugs());
  // Never fail the whole sitemap (or CI prerender) on a bad local Supabase URL.
  let autoTransportCompanies: Awaited<ReturnType<typeof getAllAutoTransportCompanies>> = [];
  try {
    autoTransportCompanies = await getAllAutoTransportCompanies();
  } catch {
    autoTransportCompanies = [];
  }

  const clusterRoutes = getClusterParentMarkets().map(
    (market) => `/moving-to/${market.slug}`
  );

  const resourceRoutes = [
    '/resources',
    ...guides.map((guide) => guide.href),
    '/resources/routes',
    ...routeGuides.map((route) => `/resources/routes/${route.slug}`),
    ...destinationGuides.map((guide) => `/resources/guides/${guide.slug}`),
  ];

  // Lender + Insurance are standalone apexes — never list /lender or /insurance on Move sitemap.
  const coreStaticRoutes = [
    '',
    '/evidence',
    '/companies',
    '/states',
    ...STATEWIDE_ROUTES,
    '/local-movers',
    '/moving-to',
    ...clusterRoutes,
    '/auto-transport',
    '/moving-calculator',
    '/tools/move-quote-check',
    '/tools/move-quote-check/compare',
    // Quote Check results stay in the browser. Do not add a dynamic report path here.
    '/verify-dot',
    '/review',
    '/compare',
    '/about',
    '/about/methodology',
    '/for-movers',
    '/contact',
    '/privacy-policy',
    '/terms-of-service',
    ...resourceRoutes,
  ];

  // Only the two Quote Check tools are indexable. A pasted report is not a URL.
  // One entry per URL: the guide list and the explicit list both carry /resources/routes.
  const indexableCoreRoutes = [...new Set(coreStaticRoutes)].filter((route) => {
    if (!route.startsWith('/tools/move-quote-check')) return true;
    return route === '/tools/move-quote-check' || route === '/tools/move-quote-check/compare';
  });

  const staticPages = indexableCoreRoutes.map((route) => {
    const lastModified = consumerSitemapLastModified(route);
    const page = {
      url: `${SITE}${route}`,
      changeFrequency: 'weekly' as const,
      priority:
        route === ''
          ? 1
        : route === '/local-movers' || route === '/california' || route === '/connecticut' || route === '/maryland' || route === '/wisconsin' || route === '/utah' || route === '/new-mexico' || route === '/idaho' || route === '/west-virginia' || route === '/montana' || route === '/indiana' || route === '/alabama' || route === '/louisiana' || route === '/kentucky' || route === '/south-carolina' || route === '/mississippi' || route === '/oklahoma' || route === '/missouri' || route === '/iowa' || route === '/arkansas' || route === '/nebraska' || route === '/florida' || route === '/georgia' || route === '/massachusetts' || route === '/tennessee' || route === '/nevada' || route === '/minnesota' || route === '/michigan' || route === '/new-jersey' || route === '/texas' || route === '/washington' || route === '/colorado' || route === '/virginia' || route === '/new-york' || route === '/illinois' || route === '/oregon' || route === '/pennsylvania' || route === '/north-carolina' || route === '/ohio'
            ? 0.9
            : route === '/verify-dot' || route === '/review'
              ? 0.88
            : route.startsWith('/resources/guides/')
              ? 0.9
              : route.startsWith('/resources/routes/')
                ? getRouteGuideSitemapPriority(
                    route.replace('/resources/routes/', ''),
                    extendedRouteSlugs.has(route.replace('/resources/routes/', ''))
                  )
                : route === '/resources/interstate-moving-costs' ||
                    route === '/resources/best-time-to-move' ||
                    route === '/resources/interstate-moving-insurance' ||
                    route === '/resources/interstate-moving-damage-claims'
                  ? 0.9
                  : route === '/moving-calculator'
                    ? 0.87
                  : route.startsWith('/moving-to/') && route !== '/moving-to'
                    ? 0.88
                    : 0.8,
    };
    if (!lastModified) return page;
    return { ...page, lastModified };
  });

  const destinationPages = getPublishedCityHubSlugs()
    .map((slug) => getMarketBySlug(slug))
    .filter((market): market is NonNullable<typeof market> => Boolean(market))
    .filter((market) => market.isClusterParent || evaluateCityHubIndexability(market).tier === 'index')
    // Index Desk noindex URLs are not listed (MOVE-GOOGLE-SEO-RECOVERY-001 item 6).
    .filter((market) => !isIndexDeskNoindexCityHub(market))
    .map((market) => ({
      url: `${SITE}${getMarketPath(market)}`,
      lastModified: CITY_HUBS_CONTENT_UPDATED,
      changeFrequency: 'weekly' as const,
      priority: getCityHubSitemapPriority(market.priority, market.slug),
    }));

  // Redirected duplicates and deferred unresolved pages (MOVE-GOOGLE-SEO-RECOVERY-001) are not
  // listed: a sitemap URL must resolve.
  const autoTransportPages = autoTransportCompanies
    .filter(
      (company) =>
        isSeoIndexableCompany(company) &&
        !isRedirectedAutoTransportSlug(company.slug) &&
        !isUnresolvedAutoTransportSlug(company.slug)
    )
    .map((company) => ({
    url: `${SITE}/auto-transport/${company.slug}`,
    lastModified: new Date(company.lastUpdated),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  return [
    ...staticPages,
    ...destinationPages,
    ...autoTransportPages,
  ];
}
