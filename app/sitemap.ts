import { STATEWIDE_ROUTES } from '@/lib/seo/statewide-routes';
import { MetadataRoute } from 'next';
import { getAllAutoTransportCompanies, getIndexableCompanySitemapEntries } from '@/lib/data-server';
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
  DESTINATION_CLUSTERS_CONTENT_UPDATED,
  RESOURCES_CONTENT_UPDATED,
} from '@/lib/seo/content-dates';
import { getMovingCompanySlugsForSitemap } from '@/lib/reviews/bridge';
import {
  getCityHubSitemapPriority,
  getRouteGuideSitemapPriority,
} from '@/lib/seo/sitemap-priority';
import { isSeoIndexableCompany } from '@/lib/provider/publication';
import { evaluateCityHubIndexability } from '@/lib/seo/city-indexability';
import { isSitemapExcludedHoldProfile } from '@/lib/seo/sitemap-hold-profiles';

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

// Next prerenders this metadata route during `next build`. The company and
// review reads can hang on Supabase and fail the deploy. Same URLs are built
// on request.
export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const extendedRouteSlugs = new Set(getExtendedRouteSlugs());
  // Never fail the whole sitemap (or CI prerender) on a bad local Supabase URL.
  let companySitemap: Awaited<ReturnType<typeof getIndexableCompanySitemapEntries>> = [];
  let autoTransportCompanies: Awaited<ReturnType<typeof getAllAutoTransportCompanies>> = [];
  try {
    companySitemap = await getIndexableCompanySitemapEntries();
  } catch {
    companySitemap = [];
  }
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
    '/contact',
    '/privacy-policy',
    '/terms-of-service',
    ...resourceRoutes,
  ];

  const indexableCoreRoutes = coreStaticRoutes.filter((route) => {
    if (!route.startsWith('/tools/move-quote-check')) return true;
    return route === '/tools/move-quote-check' || route === '/tools/move-quote-check/compare';
  });

  const staticPages = indexableCoreRoutes.map((route) => {
    const isCluster = route.startsWith('/moving-to/') && route !== '/moving-to';
    const isResource =
      route.startsWith('/resources') || route === '/moving-calculator';

    return {
      url: `${SITE}${route}`,
      lastModified: isCluster
        ? DESTINATION_CLUSTERS_CONTENT_UPDATED
        : isResource
          ? RESOURCES_CONTENT_UPDATED
          : new Date(),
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
                  : isCluster
                    ? 0.88
                    : 0.8,
    };
  });

  const companyPages = companySitemap
    .filter((company) => !isSitemapExcludedHoldProfile(company.slug))
    .map((company) => ({
    url: `${SITE}/companies/${company.slug}`,
    lastModified: new Date(company.lastUpdated),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  const destinationPages = getPublishedCityHubSlugs()
    .map((slug) => getMarketBySlug(slug))
    .filter((market): market is NonNullable<typeof market> => Boolean(market))
    .filter((market) => market.isClusterParent || evaluateCityHubIndexability(market).tier === 'index')
    .map((market) => ({
      url: `${SITE}${getMarketPath(market)}`,
      lastModified: CITY_HUBS_CONTENT_UPDATED,
      changeFrequency: 'weekly' as const,
      priority: getCityHubSitemapPriority(market.priority, market.slug),
    }));

  const autoTransportPages = autoTransportCompanies
    .filter((company) => isSeoIndexableCompany(company))
    .map((company) => ({
    url: `${SITE}/auto-transport/${company.slug}`,
    lastModified: new Date(company.lastUpdated),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  const reviewCompanyPages = (await getMovingCompanySlugsForSitemap()).map((row) => ({
    url: `${SITE}/company/${row.slug}`,
    lastModified: row.updated_at,
    changeFrequency: 'weekly' as const,
    priority: 0.75,
  }));

  return [
    ...staticPages,
    ...destinationPages,
    ...companyPages,
    ...reviewCompanyPages,
    ...autoTransportPages,
  ];
}
