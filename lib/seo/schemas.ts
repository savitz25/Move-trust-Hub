import { SITE_EMAIL } from '@/lib/contact';
import { trustHubLogoUrl } from '@/lib/hub/config';

const SITE_URL = 'https://www.movetrusthub.com';

/** Single Move Trust Hub Organization @id. Other nodes reference this; they do not repeat @type. */
export const MOVE_ORGANIZATION_ID = `${SITE_URL}/#organization`;

export const moveOrganizationRef = {
  '@id': MOVE_ORGANIZATION_ID,
} as const;

/** Parent knowledge layer — reciprocal with Ask Trust Hub Organization graph. */
export const ASK_PARENT_ORGANIZATION = {
  '@type': 'Organization' as const,
  '@id': 'https://www.asktrusthub.com/#organization',
  name: 'Ask Trust Hub',
  url: 'https://www.asktrusthub.com',
};

export const organizationSchema = {
  '@type': 'Organization',
  '@id': MOVE_ORGANIZATION_ID,
  name: 'Move Trust Hub',
  url: SITE_URL,
  logo: trustHubLogoUrl(SITE_URL),
  email: SITE_EMAIL,
  contactPoint: {
    '@type': 'ContactPoint',
    email: SITE_EMAIL,
    contactType: 'customer service',
    areaServed: 'US',
    availableLanguage: 'English',
  },
  description:
    'Research directory for moving companies in the United States, using federal, state and local regulatory records. Part of the Ask Trust Hub network under common ownership with separated research and listing order. No lead fees, no paid placements.',
  parentOrganization: { '@id': ASK_PARENT_ORGANIZATION['@id'] },
  sameAs: [
    'https://www.asktrusthub.com',
    'https://www.lendertrusthub.com',
    'https://www.insurancetrusthub.com',
    'https://www.contractortrusthub.com',
    'https://www.seniortrusthub.com',
    'https://www.investortrusthub.com',
  ],
};

export const websiteSchema = {
  '@type': 'WebSite',
  '@id': `${SITE_URL}/#website`,
  name: 'Move Trust Hub',
  url: SITE_URL,
  publisher: { '@id': `${SITE_URL}/#organization` },
  inLanguage: 'en-US',
};

export const homepageServiceSchema = {
  '@type': 'Service',
  '@id': `${SITE_URL}/#moving-directory-service`,
  name: 'Interstate Moving Company Research',
  serviceType: 'Moving company research, FMCSA authority lookup, and move planning tools',
  provider: { '@id': `${SITE_URL}/#organization` },
  areaServed: {
    '@type': 'Country',
    name: 'United States',
  },
  description:
    'Independent research of mover identity, carrier and broker roles, FMCSA authority, and state guides, plus free calculator, Verify DOT, Compare, and My Move planning tools. No lead fees and no paid placements.',
  url: SITE_URL,
  offers: {
    '@type': 'Offer',
    price: '0',
    priceCurrency: 'USD',
    description: 'Free moving research tools and directory access',
  },
};

export const homepageFaqItems = [
  {
    question: 'How do I research interstate movers on Move Trust Hub?',
    answer:
      'Start with mover identity: carrier vs broker, USDOT / MC, and current authority on the official record. Browse the research directory, use Verify DOT, then estimate volume with the calculator and compare companies side-by-side. Contact movers directly when you are ready — MoveTrustHub is not a lead marketplace.',
  },
  {
    question: 'How does Move Trust Hub help me compare long-distance movers?',
    answer:
      'Move Trust Hub shows FMCSA authority and complaint records where a matched record confirms them, plus a side-by-side comparison tool. Moderated community reviews are separate. Third-party review text is not republished. The homepage does not rank movers.',
  },
  {
    question: 'Why should I use the moving calculator before contacting movers?',
    answer:
      'Knowing your cubic footage and estimated weight helps you compare estimates fairly, avoid lowball pricing, and spot inflated quotes. Our free room-by-room inventory calculator calculates volume, weight, and recommended truck size instantly.',
  },
  {
    question: 'Is Move Trust Hub affiliated with the moving companies listed?',
    answer:
      'No. Move Trust Hub is an independent informational moving research directory. We are not affiliated with, endorsed by, or a partner of the companies listed. Company names and data are used for identification and research purposes only. Lending and insurance research live on separate specialist sites in the Ask Trust Hub network — not on movetrusthub.com.',
  },
  {
    question: 'Is Move Trust Hub only about moving?',
    answer:
      'Yes. Move Trust Hub is moving research and verification only — FMCSA-oriented mover directories, tools like Verify DOT, destination and corridor guides, and related education. It is part of the Ask Trust Hub network under common ownership with separated research and listing order, but it is not a multi-vertical directory.',
  },
];

export const calculatorFaqItems = [
  {
    question: 'How do I calculate cubic feet for an interstate move?',
    answer:
      'Add each furniture item and box to your inventory using room-by-room or quick-add mode. Move Trust Hub sums industry-standard item volumes to calculate your total cubic feet automatically. Export the list so every carrier prices the same documented load.',
  },
  {
    question: 'How accurate is the weight estimate in this moving calculator?',
    answer:
      'Weight is estimated at 7 pounds per cubic foot, a common industry average for household goods. Actual weight varies by item density and packing style. Use the estimate for planning and quote comparison — not as a binding weight ticket.',
  },
  {
    question: 'What truck size do I need based on cubic footage?',
    answer:
      'The calculator recommends a move size bracket based on your total cubic feet, including suggested truck or container size, crew size, and estimated loading time for studio through large home moves.',
  },
  {
    question: 'Should I add items by room or use quick add?',
    answer:
      'Room-by-room mode is recommended for the most accurate inventory because items are organized by space. Quick add is faster when you already know what you are moving and want a rapid estimate.',
  },
  {
    question: 'How do calculator estimates relate to county cost ranges and route guides?',
    answer:
      'Cubic-foot estimates help carriers quote consistently. County pages and interstate route guides provide editorial cost context for markets and corridors. Neither replaces a written survey estimate. After you finish, browse the FMCSA directory, local county guides, or high-demand route guides for next steps.',
  },
];

function buildFaqSchema(items: { question: string; answer: string }[], id: string) {
  return {
    '@type': 'FAQPage',
    '@id': id,
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };
}

export function buildHomepageSchemaGraph() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      websiteSchema,
      homepageServiceSchema,
      buildFaqSchema(homepageFaqItems, `${SITE_URL}/#homepage-faq`),
    ],
  };
}

export function buildAboutPageSchemaGraph() {
  const aboutUrl = `${SITE_URL}/about`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'AboutPage',
        '@id': `${aboutUrl}#webpage`,
        url: aboutUrl,
        name: 'About Move Trust Hub & Trust Center',
        description:
          'Our mission, how we present regulatory records, data sources, tools we offer, and important disclaimers. Third-party review text is not republished. No proprietary score.',
        isPartOf: { '@id': `${SITE_URL}/#website` },
        about: { '@id': `${SITE_URL}/#organization` },
        inLanguage: 'en-US',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${aboutUrl}#breadcrumb`,
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Home',
            item: SITE_URL,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'About',
            item: aboutUrl,
          },
        ],
      },
    ],
  };
}

export function buildCalculatorSchemaGraph() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        '@id': `${SITE_URL}/moving-calculator#app`,
        name: 'Moving Truck Size & Cost Calculator',
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Any',
        browserRequirements: 'Requires JavaScript',
        url: `${SITE_URL}/moving-calculator`,
        description:
          'Free room-by-room inventory calculator for cubic feet, weight, a truck size, and an interstate cost range. An estimate, not a quote.',
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
        provider: { '@id': `${SITE_URL}/#organization` },
      },
      {
        '@type': 'Service',
        '@id': `${SITE_URL}/moving-calculator#service`,
        name: 'Moving Volume & Weight Estimation',
        serviceType: 'Moving inventory and cubic feet estimation',
        provider: { '@id': `${SITE_URL}/#organization` },
        areaServed: {
          '@type': 'Country',
          name: 'United States',
        },
        url: `${SITE_URL}/moving-calculator`,
      },
      buildFaqSchema(calculatorFaqItems, `${SITE_URL}/moving-calculator#faq`),
    ],
  };
}