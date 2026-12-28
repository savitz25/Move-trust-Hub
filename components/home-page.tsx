import Link from 'next/link';
import { HomeFrontDoors } from '@/components/home/home-front-doors';
import { getStatePath } from '@/lib/local-movers/paths';
import { localStates } from '@/lib/local-movers/states';
import { HomeIntelEvents } from '@/components/home/home-intel-events';
import { HomeIntelHero } from '@/components/home/home-intel-hero';
import { HomePlanSection } from '@/components/home/home-plan-section';
import { HomePlaybook } from '@/components/home/home-playbook';
import { HomeQuoteCheckSpotlight } from '@/components/home/home-quote-check-spotlight';
import { HomeWelcomeBackBar } from '@/components/home/home-welcome-back-bar';
import { NetworkTrustBlock } from '@/components/move/network-trust-block';
import { FaqSection } from '@/components/seo/faq-section';
import { homepageFaqItems } from '@/lib/seo/schemas';

/** Existing route guides that return 200 with no redirect. */
const POPULAR_ROUTE_LINKS = [
  { href: '/resources/routes/california-to-texas', label: 'California to Texas' },
  { href: '/resources/routes/new-york-to-florida', label: 'New York to Florida' },
  { href: '/resources/routes/california-to-florida', label: 'California to Florida' },
  { href: '/resources/routes/new-york-to-texas', label: 'New York to Texas' },
  { href: '/resources/routes/texas-to-california', label: 'Texas to California' },
  { href: '/resources/routes/florida-to-new-york', label: 'Florida to New York' },
  { href: '/resources/routes/california-to-new-york', label: 'California to New York' },
  { href: '/resources/routes/illinois-to-florida', label: 'Illinois to Florida' },
  { href: '/resources/routes/new-jersey-to-florida', label: 'New Jersey to Florida' },
  { href: '/resources/routes/pennsylvania-to-florida', label: 'Pennsylvania to Florida' },
  { href: '/resources/routes/east-coast-to-west-coast', label: 'East Coast to West Coast' },
  { href: '/resources/routes/california-to-arizona', label: 'California to Arizona' },
] as const;

/**
 * Front door: hero, four research doors, quote-check spotlight, playbook,
 * then a plain link to the evidence inventory.
 */
export function HomePage() {
  return (
    <div className="flex flex-col">
      <HomeIntelEvents />
      <HomeWelcomeBackBar />
      <HomeIntelHero />
      <HomeFrontDoors />
      <HomeQuoteCheckSpotlight />
      <HomePlaybook />
      <p className="mx-auto max-w-6xl px-4 py-8 text-sm text-[#1E293B] sm:px-6">
        <Link href="/evidence" className="font-medium text-primary underline-offset-4 hover:underline">
          Evidence inventory
        </Link>
      </p>
      <section aria-labelledby="home-research-links" className="border-t">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <h2 id="home-research-links" className="text-base font-semibold text-[#1E293B]">
            Research by state & popular routes
          </h2>
          <h3 className="mt-4 text-sm font-medium text-[#1E293B]">States</h3>
          <ul className="mt-2 columns-2 gap-x-6 text-sm sm:columns-3 lg:columns-4">
            {localStates.map((state) => (
              <li key={state.slug} className="break-inside-avoid py-0.5">
                <Link
                  href={getStatePath(state.slug)}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {state.name}
                </Link>
              </li>
            ))}
          </ul>
          <h3 className="mt-6 text-sm font-medium text-[#1E293B]">Popular routes</h3>
          <ul className="mt-2 columns-1 gap-x-6 text-sm sm:columns-2">
            {POPULAR_ROUTE_LINKS.map((route) => (
              <li key={route.href} className="break-inside-avoid py-0.5">
                <Link href={route.href} className="text-primary underline-offset-4 hover:underline">
                  {route.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <HomePlanSection />

      <div className="content-auto border-t">
        <FaqSection title="Frequently asked questions" items={homepageFaqItems} />
      </div>
      <NetworkTrustBlock />
    </div>
  );
}
