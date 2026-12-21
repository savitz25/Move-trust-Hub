import Link from 'next/link';
import type { StateMeasureList } from '@/lib/intelligence/state-measure-lists';
import { homepageMetric } from '@/lib/intelligence/state-measure-lists';

const number = new Intl.NumberFormat('en-US');

export function StateMeasureListPage({ list }: { list: StateMeasureList }) {
  const metric = homepageMetric(list.metricKey);
  const asOf = (metric.sourceAsOf ?? metric.snapshotAsOf ?? '').slice(0, 10);
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/" className="hover:underline">Home</Link>
        <span aria-hidden="true"> / </span>
        <Link href={list.statePath} className="hover:underline">{list.stateName}</Link>
        <span aria-hidden="true"> / </span>
        <span>{list.identifierLabel} list</span>
      </nav>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">{list.title}</h1>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground sm:text-base">{list.description}</p>

      <section aria-labelledby="grain-heading" className="mt-6 rounded-2xl border bg-muted/30 p-4 sm:p-5">
        <h2 id="grain-heading" className="text-base font-semibold">What this list counts</h2>
        <p className="mt-1 text-sm">
          <span className="font-semibold tabular-nums" data-testid="state-measure-list-count">{number.format(list.rows.length)}</span> rows. {list.grainLabel}
        </p>
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm">
          {list.doesNotCount.map((line) => <li key={line}>{line}</li>)}
        </ul>
        {list.excludedNote ? <p className="mt-2 text-sm">{list.excludedNote}</p> : null}
        <p className="mt-2 text-xs text-muted-foreground">
          Source: <a href={list.sourceUrl} className="underline underline-offset-2" rel="noopener noreferrer" target="_blank">{list.sourceAgency}</a>
          {asOf ? <> · Source as of {asOf}</> : null}. Confirm current status with the agency before relying on a row.
        </p>
      </section>

      <div className="mt-6 overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[640px] text-left text-sm">
          <caption className="sr-only">{list.title}</caption>
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2">Name (as listed)</th>
              <th scope="col" className="px-3 py-2">{list.identifierLabel}</th>
              <th scope="col" className="px-3 py-2">{list.statusLabel}</th>
              {list.detailLabel ? <th scope="col" className="px-3 py-2">{list.detailLabel}</th> : null}
            </tr>
          </thead>
          <tbody>
            {list.rows.map((row) => (
              <tr key={row.key} className="border-t align-top">
                <td className="px-3 py-2">
                  <span className="font-medium">{row.name}</span>
                  {row.secondaryName ? <span className="block text-xs text-muted-foreground">{row.secondaryName}</span> : null}
                </td>
                <td className="px-3 py-2 tabular-nums">{row.identifier}</td>
                <td className="px-3 py-2">{row.status ?? 'Not printed'}</td>
                {list.detailLabel ? <td className="px-3 py-2">{row.detail ?? 'Not printed'}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-6 text-sm">
        <Link href={list.statePath} className="font-semibold underline underline-offset-2">Back to {list.stateName} household-goods research</Link>
      </p>
    </main>
  );
}
