import Link from 'next/link';
import { ASK_TRUST_HUB } from '@/lib/network/ask-trust-hub';

const DOORS = [
  {
    title: 'Research movers',
    body: 'Read a published profile. Order is not a ranking.',
    href: '/companies',
  },
  {
    title: 'Verify a USDOT',
    body: 'Look up a number and open the official FMCSA record.',
    href: '/verify-dot',
  },
  {
    title: 'Quote Check',
    body: 'Check an estimate for missing identity and document gaps. Not a price score.',
    href: '/tools/move-quote-check',
  },
  {
    title: 'Move Plan',
    body: 'Build one inventory and a shortlist. Movers get it only if you send it.',
    href: '/my-move',
  },
] as const;

export function HomeFrontDoors() {
  return (
    <section aria-labelledby="home-doors-heading" className="border-b border-border/60 bg-white">
      <div className="move-section-inner py-8 sm:py-10">
        <h2 id="home-doors-heading" className="sr-only">
          Start here
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {DOORS.map((door) => (
            <li key={door.href}>
              <Link
                href={door.href}
                className="flex h-full flex-col rounded-2xl border border-border bg-white p-5 no-underline hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <span className="text-lg font-semibold text-[#0A2540]">{door.title}</span>
                <span className="mt-2 text-sm leading-relaxed text-muted-foreground">{door.body}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-6 max-w-3xl text-sm leading-relaxed text-[#1E293B]">
          Core research is free. We do not sell placement, ranking, or leads. A Move Plan email goes only to you.{' '}
          <a href={ASK_TRUST_HUB.revenueUrl} className="font-medium text-primary underline-offset-4 hover:underline">
            How we make money
          </a>
        </p>
      </div>
    </section>
  );
}
