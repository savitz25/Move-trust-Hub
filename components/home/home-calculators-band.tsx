import Link from 'next/link';

type Door = {
  title: string;
  body: string;
  href: string;
  cta: string;
  primary?: boolean;
  secondary?: { href: string; label: string };
};

const DOORS: readonly Door[] = [
  {
    title: 'Moving Calculator',
    body: 'Build a room-by-room inventory and estimate cubic feet, weight, and truck size before you compare written estimates.',
    href: '/moving-calculator',
    cta: 'Open moving calculator',
    primary: true,
  },
  {
    title: 'Move Quote Check',
    body: 'Already have a written estimate? See what to ask about before you sign or pay a deposit.',
    href: '/tools/move-quote-check',
    cta: 'Check a quote',
    secondary: { href: '/tools/move-quote-check/compare', label: 'Compare two estimates →' },
  },
  {
    title: 'Verify a USDOT number',
    body: 'Look up a USDOT or MC number and open the official FMCSA record for the company on the estimate.',
    href: '/verify-dot',
    cta: 'Verify a mover',
  },
  {
    title: 'Auto Transport Calculator',
    body: 'Get an instant open or enclosed car shipping estimate from pickup ZIP to delivery ZIP.',
    href: '/auto-transport',
    cta: 'Open auto transport calculator',
  },
];

/**
 * Homepage four doors, directly under the hero, so the main tools are visible
 * without opening the menu or scrolling to the tools grid.
 */
export function HomeCalculatorsBand() {
  return (
    <section
      id="free-planning-tools"
      aria-labelledby="free-tools-heading"
      className="border-b border-border/70 bg-[#FAFBFC]"
      data-home-doors
    >
      <div className="move-section-inner py-8 sm:py-10">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
          Free tools to get started
        </p>
        <h2
          id="free-tools-heading"
          className="mt-2 max-w-3xl text-2xl font-semibold tracking-tight text-[#0A2540] sm:text-3xl"
        >
          Size the shipment, check the quote, verify the mover
        </h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          Independent planning tools. Not quotes, not a ranking, and not a lead form.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {DOORS.map((door) => (
            <article
              key={door.href}
              className="flex h-full flex-col rounded-2xl border border-border bg-white p-5 sm:p-6"
            >
              <h3 className="text-lg font-semibold text-[#0A2540]">{door.title}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{door.body}</p>
              <Link
                prefetch={false}
                href={door.href}
                className={
                  door.primary
                    ? 'move-cta mt-5 inline-flex h-11 items-center justify-center rounded-xl px-5 text-sm font-semibold'
                    : 'mt-5 inline-flex h-11 items-center justify-center rounded-xl border border-border bg-white px-5 text-sm font-semibold text-[#0A2540] hover:border-primary/40'
                }
              >
                {door.cta}
              </Link>
              {door.secondary ? (
                <Link
                  prefetch={false}
                  href={door.secondary.href}
                  className="mt-3 text-center text-sm font-medium text-primary hover:underline"
                >
                  {door.secondary.label}
                </Link>
              ) : null}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
