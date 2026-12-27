import Link from 'next/link';

const DOORS = [
  {
    title: 'Research movers',
    body: 'See who is a carrier and who is a broker, then open the official record.',
    href: '/companies',
  },
  {
    title: 'Verify a USDOT',
    body: 'Look up a number and open the official FMCSA record.',
    href: '/verify-dot',
  },
  {
    title: 'Quote Check',
    body: 'Check an estimate for missing identity, deposits, and payment terms.',
    href: '/tools/move-quote-check',
  },
  {
    title: 'Move Plan',
    body: 'Build one inventory and a shortlist. You send it. We don’t.',
    href: '/my-move',
  },
] as const;

export function HomeFrontDoors() {
  return (
    <section aria-labelledby="home-doors-heading" className="border-b border-border/60 bg-white">
      <div className="move-section-inner py-4 sm:py-10">
        <h2 id="home-doors-heading" className="sr-only">
          Start here
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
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
        <p className="mt-4 max-w-3xl text-sm leading-relaxed text-[#1E293B]">
          You decide. Order is not a ranking, and a quote check is not a price score.
        </p>
      </div>
    </section>
  );
}
