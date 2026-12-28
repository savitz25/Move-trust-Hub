import { SITE_EMAIL } from '@/lib/contact';
import {
  getHubConfig,
  insuranceHubLogoUrl,
  lenderHubLogoUrl,
  trustHubLogoUrl,
} from '@/lib/hub/config';
import { INSURANCE_SITE_URL, LENDER_SITE_URL } from '@/lib/hub/domains';
import { hubCanonicalUrl } from '@/lib/hub/paths';
import type { HubId } from '@/lib/hub/types';
import { organizationSchema } from '@/lib/seo/schemas';
import { SITE_URL } from '@/lib/seo/site-metadata';

/**
 * Network parent (Ask Trust Hub) — cited by specialist hubs via parentOrganization.
 * @id kept stable for existing graphs that still reference this node name in code.
 */
export const CONSUMER_TRUST_HUB_ORG = {
  '@type': 'Organization' as const,
  '@id': 'https://www.asktrusthub.com/#organization',
  name: 'Ask Trust Hub',
  url: 'https://www.asktrusthub.com',
  description:
    'Independent consumer research network and trust infrastructure behind MoveTrustHub, InsuranceTrustHub, and LenderTrustHub. No lead fees, no paid placements.',
};

/** @deprecated Use CONSUMER_TRUST_HUB_ORG (now Ask Trust Hub) */
export const ASK_TRUST_HUB_ORG = CONSUMER_TRUST_HUB_ORG;

const HUB_CONTACT_EMAIL: Record<HubId, string> = {
  move: SITE_EMAIL,
  insurance: SITE_EMAIL,
  lender: SITE_EMAIL,
};

export function buildHubOrganizationSchema(hub: HubId) {
  const config = getHubConfig(hub);
  const hubUrl = hubCanonicalUrl(hub, '/');
  const logo =
    hub === 'insurance'
      ? insuranceHubLogoUrl(INSURANCE_SITE_URL)
      : hub === 'lender'
        ? lenderHubLogoUrl(LENDER_SITE_URL)
        : trustHubLogoUrl(SITE_URL);

  const proseName =
    hub === 'move'
      ? 'Move Trust Hub'
      : hub === 'insurance'
        ? 'Insurance Trust Hub'
        : 'Lender Trust Hub';

  return {
    '@type': 'Organization',
    '@id': `${hubUrl}#organization`,
    name: proseName,
    url: hubUrl,
    logo,
    parentOrganization: { '@id': CONSUMER_TRUST_HUB_ORG['@id'] },
    sameAs: ['https://www.asktrusthub.com'],
    description: config.tagline,
    contactPoint: {
      '@type': 'ContactPoint',
      email: HUB_CONTACT_EMAIL[hub],
      contactType: 'customer service',
      areaServed: 'US',
      availableLanguage: 'English',
    },
  };
}

/** Root schema for insurancetrusthub.com — one hub Organization. Ask is an @id reference. */
export function buildInsuranceStandaloneRootSchema() {
  const org = buildHubOrganizationSchema('insurance');
  const website = buildHubWebsiteSchema('insurance');
  return {
    '@context': 'https://schema.org',
    '@graph': [org, website],
  };
}

export function buildWebsiteSearchAction(target: string) {
  return {
    '@type': 'SearchAction',
    target,
    'query-input': 'required name=search_term_string',
  };
}

export function buildHubWebsiteSchema(
  hub: HubId,
  options?: { searchTarget?: string }
) {
  const config = getHubConfig(hub);
  const hubUrl = hubCanonicalUrl(hub, '/');

  return {
    '@type': 'WebSite',
    '@id': `${hubUrl}#website`,
    name: config.siteName,
    url: hubUrl,
    publisher: { '@id': `${hubUrl}#organization` },
    isPartOf: { '@id': CONSUMER_TRUST_HUB_ORG['@id'] },
    inLanguage: 'en-US',
    ...(options?.searchTarget
      ? { potentialAction: buildWebsiteSearchAction(options.searchTarget) }
      : {}),
  };
}

/**
 * Root layout for Move host — Move Trust Hub Organization + WebSite only.
 * Do not emit InsuranceTrustHub (or network parent naming insurance) as a primary entity.
 * Hub-specific graphs live on lender/insurance routes / ITH host.
 */
export function buildTrustHubNetworkSchema() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      organizationSchema,
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        name: 'Move Trust Hub',
        url: SITE_URL,
        publisher: { '@id': organizationSchema['@id'] },
        isPartOf: { '@id': CONSUMER_TRUST_HUB_ORG['@id'] },
        inLanguage: 'en-US',
      },
    ],
  };
}

export function buildHubHomeSchemaGraph(
  hub: HubId,
  faqItems?: { question: string; answer: string }[],
  options?: { searchTarget?: string }
) {
  const config = getHubConfig(hub);
  const hubUrl = hubCanonicalUrl(hub, '/');
  const website = buildHubWebsiteSchema(hub, options);
  const orgId = `${hubUrl}#organization`;

  // Root layout already emits the one Organization node. This graph only references it.
  const graph: Record<string, unknown>[] = [website];

  if (hub === 'move') {
    graph.push({
      '@type': 'Service',
      '@id': `${hubUrl}#service`,
      name: 'Interstate Moving Company Directory',
      serviceType: 'Moving company comparison and mover research',
      provider: { '@id': orgId },
      areaServed: { '@type': 'Country', name: 'United States' },
      url: hubUrl,
    });
  }

  if (hub === 'lender') {
    graph.push({
      '@type': 'Service',
      '@id': `${hubUrl}#service`,
      name: 'Mortgage Lender Directory',
      serviceType: 'NMLS-verified mortgage lender comparison',
      provider: { '@id': orgId },
      areaServed: { '@type': 'Country', name: 'United States' },
      url: hubUrl,
    });
  }

  if (hub === 'insurance') {
    graph.push({
      '@type': 'Service',
      '@id': `${hubUrl}#service`,
      name: 'Insurance Agent Directory',
      serviceType: 'DOI-verified insurance agent comparison',
      provider: { '@id': orgId },
      areaServed: { '@type': 'Country', name: 'United States' },
      url: hubUrl,
    });
  }

  if (faqItems?.length) {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${hubUrl}#faq`,
      mainEntity: faqItems.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
    name: config.siteName,
  };
}

export function buildBreadcrumbSchema(
  hub: HubId,
  items: { name: string; path: string }[]
) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: hubCanonicalUrl(hub, item.path),
    })),
  };
}
