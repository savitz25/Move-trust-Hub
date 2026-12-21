import Link from 'next/link';
import type { StateRosterListingModel } from '@/lib/intelligence/state-roster-listing';

const number = new Intl.NumberFormat('en-US');

export function StateRosterListing({ model }: { model: StateRosterListingModel }) {
  const showProfiles = model.rows.some((row) => row.profileHref);
  const showDates = model.rows.some((row) => row.bulletinDate);
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="max-w-4xl text-3xl font-semibold tracking-tight text-[#0A2540] sm:text-4xl">{model.title}</h1>
      {model.header ? (
        <p className="mt-4 max-w-3xl text-base leading-relaxed text-[#0A2540]" data-listing-header>{model.header}</p>
      ) : null}
      <p className="mt-4 text-3xl font-semibold tabular-nums text-[#0A2540]" data-listing-count={model.listingCount}>
        {number.format(model.listingCount)}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">{model.countLabel}</p>
      {model.notes.map((note) => (
        <p key={note} className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground">{note}</p>
      ))}
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {model.related.map((link) => (
          <li key={link.href}>
            {link.href.startsWith('http://') || link.href.startsWith('https://') ? (
              <a href={link.href} className="font-semibold text-primary hover:underline" rel="noreferrer">{link.label}</a>
            ) : (
              <Link href={link.href} className="font-semibold text-primary hover:underline">{link.label}</Link>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-border [content-visibility:auto]">
        <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
          <caption className="sr-only">
            {model.title}. {number.format(model.rows.length)} acquired rows in this table.
          </caption>
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              {showDates ? <th scope="col" className="px-3 py-2 font-semibold">Bulletin date</th> : null}
              <th scope="col" className="px-3 py-2 font-semibold">Name</th>
              <th scope="col" className="px-3 py-2 font-semibold">{model.identifierHeading}</th>
              <th scope="col" className="px-3 py-2 font-semibold">Status</th>
              {showProfiles ? <th scope="col" className="px-3 py-2 font-semibold">Profile</th> : null}
            </tr>
          </thead>
          <tbody>
            {model.rows.map((row, index) => (
              <tr key={`${row.bulletinDate ?? ''}-${row.identifier}-${index}`} className="border-t border-border align-top">
                {showDates ? <td className="px-3 py-2 font-mono text-xs">{row.bulletinDate}</td> : null}
                <td className="px-3 py-2">{row.name}</td>
                <td className="px-3 py-2 font-mono text-xs">{row.identifier}</td>
                <td className="px-3 py-2">{row.status}</td>
                {showProfiles ? (
                  <td className="px-3 py-2">
                    {row.profileHref ? <Link href={row.profileHref} className="font-semibold text-primary hover:underline">Profile</Link> : '—'}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
