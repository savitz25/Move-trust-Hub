import Link from 'next/link';
import { HomeFrontDoors } from '@/components/home/home-front-doors';
import { HomeIntelEvents } from '@/components/home/home-intel-events';
import { HomeIntelHero } from '@/components/home/home-intel-hero';
import { HomePlanSection } from '@/components/home/home-plan-section';
import { HomePlaybook } from '@/components/home/home-playbook';
import { HomeQuoteCheckSpotlight } from '@/components/home/home-quote-check-spotlight';
import { HomeWelcomeBackBar } from '@/components/home/home-welcome-back-bar';
import { NetworkTrustBlock } from '@/components/move/network-trust-block';
import { FaqSection } from '@/components/seo/faq-section';
import { homepageFaqItems } from '@/lib/seo/schemas';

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
      <HomePlanSection />

      <div className="content-auto border-t">
        <FaqSection title="Frequently asked questions" items={homepageFaqItems} />
      </div>
      <NetworkTrustBlock />
    </div>
  );
}
