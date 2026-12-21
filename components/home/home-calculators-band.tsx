import Link from 'next/link';

/**
 * Homepage calculator entry — sits directly under the hero so both tools
 * are visible without opening the menu or scrolling to the tools grid.
 */
export function HomeCalculatorsBand() {
  return (
    <section
      id="free-planning-tools"
      aria-labelledby="free-tools-heading"
      className="border-b border-border/70 bg-[#FAFBFC]"
    >
      <div className="move-section-inner py-8 sm:py-10">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
          Free tools to get started
        </p>
        <h2
          id="free-tools-heading"
          className="mt-2 max-w-3xl text-2xl font-semibold tracking-tight text-[#0A2540] sm:text-3xl"
        >
          Size the shipment before you compare movers
        </h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          Independent planning estimates. Not quotes, not a ranking, and not a lead form.
        </p>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <article className="flex h-full flex-col rounded-2xl border border-border bg-white p-5 sm:p-6">
            <h3 className="text-lg font-semibold text-[#0A2540]">Moving Calculator</h3>
            <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">
              Build a room-by-room inventory and estimate cubic feet, weight, and truck size
              before you compare written estimates.
            </p>
            <Link
              prefetch={false}
              href="/moving-calculator"
              className="move-cta mt-5 inline-flex h-11 items-center justify-center rounded-xl px-5 text-sm font-semibold"
            >
              Open moving calculator
            </Link>
          </article>
          <article className="flex h-full flex-col rounded-2xl border border-border bg-white p-5 sm:p-6">
            <h3 className="text-lg font-semibold text-[#0A2540]">Auto Transport Calculator</h3>
            <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">
              Get an instant open or enclosed car shipping estimate from pickup ZIP to delivery ZIP.
            </p>
            <Link
              prefetch={false}
              href="/auto-transport"
              className="mt-5 inline-flex h-11 items-center justify-center rounded-xl border border-border bg-white px-5 text-sm font-semibold text-[#0A2540] hover:border-primary/40"
            >
              Open auto transport calculator
            </Link>
          </article>
        </div>
      </div>
    </section>
  );
}
