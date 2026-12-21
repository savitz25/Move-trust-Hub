import Link from 'next/link';
import { LocalMoversBreadcrumbs } from '@/components/local-movers/local-movers-breadcrumbs';
import {
  FDACS_LIST_GRAIN,
  FDACS_LIST_ROUTES,
  type FdacsListKind,
} from '@/lib/intelligence/florida-fdacs-routes';
import type { FdacsListPayload } from '@/lib/intelligence/florida-fdacs-list';

const number = new Intl.NumberFormat('en-US');

const VIEWS: Array<{ kind: FdacsListKind; href: string; label: string }> = [
  { kind: 'florida_fdacs_im_registrations', href: FDACS_LIST_ROUTES.florida_fdacs_im_registrations, label: 'All IM registrations' },
  { kind: 'florida_fdacs_im_active_registrations', href: FDACS_LIST_ROUTES.florida_fdacs_im_active_registrations, label: 'Active IM registrations' },
  { kind: 'florida_fdacs_mb_active_registrations', href: FDACS_LIST_ROUTES.florida_fdacs_mb_active_registrations, label: 'Active moving brokers' },
  { kind: 'florida_fdacs_verified_identity_links', href: FDACS_LIST_ROUTES.florida_fdacs_verified_identity_links, label: 'Verified identity links' },
];

const COPY: Record<FdacsListKind, { title: string; countLabel: string; scope: string }> = {
  florida_fdacs_im_registrations: {
    title: 'Florida FDACS intrastate mover registrations',
    countLabel: 'intrastate mover registration rows',
    scope: 'This table is every stored FDACS Intrastate Mover registration row.',
  },
  florida_fdacs_im_active_registrations: {
    title: 'Active Florida FDACS intrastate mover registrations',
    countLabel: 'active intrastate mover registration rows',
    scope: 'This table keeps only stored rows whose status is active.',
  },
  florida_fdacs_mb_active_registrations: {
    title: 'Active Florida FDACS moving-broker registrations',
    countLabel: 'active moving-broker registration rows',
    scope: 'This table is the stored active FDACS Moving Broker registration rows. Broker rows are not intrastate mover registrations.',
  },
  florida_fdacs_verified_identity_links: {
    title: 'Florida FDACS verified state-to-profile links',
    countLabel: 'verified state-to-profile links',
    scope: 'This table is the stored Intrastate Mover rows with verification state VERIFIED. A link is not an endorsement, and it is not a count of unique movers.',
  },
};

export function FloridaFdacsRegistrationList({ list }: { list: FdacsListPayload }) {
  const copy = COPY[list.kind];
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <LocalMoversBreadcrumbs
        crumbs={[
          { label: 'Home', href: '/' },
          { label: 'Florida research', href: '/florida' },
          { label: copy.title },
        ]}
      />
      <header className="border-b border-border pb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Florida · FDACS research</p>
        <h1 className="mt-2 max-w-4xl text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{copy.title}</h1>
        <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-foreground sm:text-base">{FDACS_LIST_GRAIN}</p>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground sm:text-base">{copy.scope}</p>
        <nav aria-label="FDACS registration lists" className="mt-6">
          <ul className="flex flex-wrap gap-2">
            {VIEWS.map((view) => (
              <li key={view.kind}>
                <Link
                  href={view.href}
                  aria-current={view.kind === list.kind ? 'page' : undefined}
                  className="inline-flex min-h-11 items-center rounded-full border border-border bg-background px-4 py-2 text-sm font-medium text-foreground no-underline hover:border-primary/40 aria-[current=page]:border-primary aria-[current=page]:text-primary"
                >
                  {view.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      {list.unavailable ? (
        <p className="mt-8 max-w-3xl text-sm leading-relaxed text-muted-foreground" data-fdacs-list={list.kind} data-fdacs-row-count="unavailable">
          This registration list could not be loaded. The homepage measure stays a stored count, and a missing list is not zero.
        </p>
      ) : (
        <section className="mt-8" aria-labelledby="fdacs-list-heading">
          <h2 id="fdacs-list-heading" className="text-xl font-semibold tracking-tight">
            <span data-fdacs-list={list.kind} data-fdacs-row-count={list.total}>{number.format(list.total)}</span> {copy.countLabel}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
            Name, registration status, and identifier are the stored FDACS row. City is shown when the registration record has one. A company profile appears only when a verified identity link points at a public research profile.
          </p>
          <div className="mt-4 overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[760px] text-left text-sm">
              <caption className="sr-only">{copy.title}</caption>
              <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2">Name</th>
                  <th scope="col" className="px-3 py-2">Registration</th>
                  <th scope="col" className="px-3 py-2">Status</th>
                  <th scope="col" className="px-3 py-2">City</th>
                  <th scope="col" className="px-3 py-2">Company profile</th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((row) => (
                  <tr key={row.id} className="border-t align-top">
                    <td className="px-3 py-2">
                      {row.name}
                      {row.dba ? <span className="text-muted-foreground"> · d/b/a {row.dba}</span> : null}
                    </td>
                    <td className="px-3 py-2 font-mono">{row.identifier}</td>
                    <td className="px-3 py-2">{row.status}</td>
                    <td className="px-3 py-2">{row.city ?? 'Not recorded'}</td>
                    <td className="px-3 py-2">
                      {row.profileHref ? (
                        <Link href={row.profileHref} className="font-medium text-primary underline-offset-2 hover:underline">
                          Company profile
                        </Link>
                      ) : row.verifiedWithoutPublicProfile ? (
                        'Verified link, profile not public'
                      ) : (
                        'None'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
