import Link from 'next/link';
import {
  washingtonDirectoryListing,
  type WashingtonDirectoryListing,
} from '@/lib/intelligence/washington-directory-listings';

const number = new Intl.NumberFormat('en-US');

function cellText(value: string | null, emptyLabel: string): string {
  return value && value.trim() ? value : emptyLabel;
}

export function WashingtonDirectoryList({ model = washingtonDirectoryListing() }: { model?: WashingtonDirectoryListing }) {
  const listed = number.format(model.listingCount);
  const accepted = number.format(model.acceptedHeaderCount);
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="max-w-4xl text-3xl font-semibold tracking-tight text-[#0A2540] sm:text-4xl">{model.title}</h1>
      <p className="mt-4 max-w-3xl text-base leading-relaxed text-[#0A2540]">{model.grain}</p>
      <p className="mt-4 text-3xl font-semibold tabular-nums text-[#0A2540]" data-listing-count={model.listingCount}>
        {listed}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">Active UTC directory results on this page</p>
      <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground">
        The homepage card keeps {accepted}, the official directory header on {model.acceptedRetrievedOn} ({model.acceptedHeaderText}). This page lists the {listed} Active results collected on {model.retrievedOn}. That recollection ran from “{model.firstHeaderText}” through “{model.lastHeaderText}.” Results that are no longer in the Active filter are not invented here.
      </p>
      <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground">
        {number.format(model.pairedUtcIds)} UTC IDs appear on two result rows. Those rows share a name, UBI, and UTC company path, and the directory lists a different USDOT on each row. This table has {listed} results and {number.format(model.distinctUtcIds)} UTC IDs. A repeated UTC ID stays a directory result.
      </p>
      <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground">
        Every row’s industry on the source table is Household Goods Carriers. USDOT text is copied from the directory cell, including N/A, Coming, Under 16,001, and a blank cell. The downloadable UTC household-goods bulk roster is still not acquired. This list is the open HTML directory.
      </p>
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <li>
          <Link href="/washington" className="font-semibold text-primary hover:underline">Washington intelligence</Link>
        </li>
        <li>
          <a href={model.sourceUrl} className="font-semibold text-primary hover:underline" rel="noreferrer">UTC household-goods directory</a>
        </li>
      </ul>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-border [content-visibility:auto]">
        <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
          <caption className="sr-only">
            {model.title}. {listed} collected directory results in this table.
          </caption>
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-semibold">Name</th>
              <th scope="col" className="px-3 py-2 font-semibold">DBA</th>
              <th scope="col" className="px-3 py-2 font-semibold">UTC ID</th>
              <th scope="col" className="px-3 py-2 font-semibold">UBI</th>
              <th scope="col" className="px-3 py-2 font-semibold">USDOT</th>
              <th scope="col" className="px-3 py-2 font-semibold">Status</th>
              <th scope="col" className="px-3 py-2 font-semibold">UTC record</th>
            </tr>
          </thead>
          <tbody>
            {model.rows.map((row) => (
              <tr key={row.resultIndex} data-directory-row={row.resultIndex} className="border-t border-border align-top">
                <td className="px-3 py-2">{row.name}</td>
                <td className="px-3 py-2">{row.dba.length ? row.dba.join('; ') : 'None on the directory'}</td>
                <td className="px-3 py-2 font-mono text-xs">{row.utcId}</td>
                <td className="px-3 py-2 font-mono text-xs">{cellText(row.ubi, 'Blank on the directory')}</td>
                <td className="px-3 py-2 font-mono text-xs">{cellText(row.usdot, 'Blank on the directory')}</td>
                <td className="px-3 py-2">{row.status}</td>
                <td className="px-3 py-2">
                  <a href={`https://www.utc.wa.gov${row.companyPath}`} className="font-semibold text-primary hover:underline" rel="noreferrer">UTC record</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
