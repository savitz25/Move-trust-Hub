import { STATEWIDE_ROUTES } from '@/lib/seo/statewide-routes';
import { MetadataRoute } from 'next';
import { getAllAutoTransportCompanies } from '@/lib/data-server';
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

// Next prerenders this metadata route during `next build`. The company
// read can hang on Supabase and fail the deploy. Same URLs are built
// on request. /sitemap.xml is the index; profiles are a separate child
// so Search Console can report them on their own.
export const dynamic = 'force-dynamic';

export async function generateSitemaps() {
  return [{ id: 'pages' }, { id: 'profiles' }];
}

export default async function sitemap({
  id,
}: {
  id: string;
}): Promise<MetadataRoute.Sitemap> {
  if (id === 'profiles') return profileSitemap();
  return pageSitemap();
}

async function profileSitemap(): Promise<MetadataRoute.Sitemap> {
  const { getAllCompanies } = await import('@/lib/data-server');
  const { profileSitemapCompanies } = await import('@/lib/seo/profile-index-policy');
  let companies: Awaited<ReturnType<typeof getAllCompanies>> = [];
  try {
    companies = await getAllCompanies();
  } catch {
    companies = [];
  }
  return profileSitemapCompanies(
    companies.filter((company) => !isSitemapExcludedHoldProfile(company.slug)),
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
  const indexableCoreRoutes = coreStaticRoutes.filter((route) => {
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

  return [
    ...staticPages,
    ...destinationPages,
    ...autoTransportPages,
  ];
}
