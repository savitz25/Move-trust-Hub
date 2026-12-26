import Link from 'next/link';

const STEPS = [
  {
    n: '01',
    title: 'Understand your move',
    body: 'Name the route, the load, and whether the job stays in one state or crosses a state line.',
    href: '/resources/how-to-choose',
  },
  {
    n: '02',
    title: 'Research movers',
    body: 'Read a published profile. Order is not a ranking.',
    href: '/companies',
  },
  {
    n: '03',
    title: 'Verify official records',
    body: 'Look up a number and open the official FMCSA record.',
    href: '/verify-dot',
  },
  {
    n: '04',
    title: 'Compare evidence',
    body: 'Set the official records next to each other. You compare. You decide.',
    href: '/compare',
    extra: [
      { href: '/tools/move-quote-check', label: 'Check a quote' },
      { href: '/tools/move-quote-check/compare', label: 'Compare two estimates' },
    ],
  },
  {
    n: '05',
    title: 'Plan and save',
    body: 'Build one inventory and a shortlist. Movers get it only if you send it.',
    href: '/my-move',
  },
  {
    n: '06',
    title: 'Examine the estimate',
    body: 'After inventory, shortlist, and Verify DOT, review a written estimate or normalize two quotes. You decide.',
    href: '/tools/move-quote-check',
  },
] as const;

export function HomePlaybook() {
  return (
    <section aria-labelledby="playbook-heading" className="move-section border-t border-border/60">
      <div className="move-section-inner">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
          Your move playbook
        </p>
        <h2 id="playbook-heading" className="mt-2 text-3xl font-semibold tracking-tight text-[#0A2540] sm:text-4xl">
          Understand. Research. Plan. You decide.
        </h2>
        <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {STEPS.map((step) => (
            <li key={step.n}>
              <p className="font-mono text-sm text-primary">STEP {step.n}</p>
              <h3 className="mt-1 text-lg font-semibold text-[#0A2540]">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
              <Link href={step.href} className="mt-3 inline-block text-sm font-medium text-primary hover:underline">
                Continue
              </Link>
              {'extra' in step ? (
                <ul className="mt-2 space-y-1">
                  {step.extra.map((link) => (
                    <li key={link.href}>
                      <Link
                        prefetch={false}
                        href={link.href}
                        className="text-sm font-medium text-primary hover:underline"
                      >
                        {link.label} →
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
