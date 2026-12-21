import Link from 'next/link';

export type AcquiredRegulatoryRow = {
  id: string;
  name: string | null;
  status: string;
  sourceNote: string;
  sourceUrl: string;
  date?: string;
  location?: string;
};

type AcquiredRegulatoryRowsProps = {
  title: string;
  description: string;
  disclaimer: string;
  rows: AcquiredRegulatoryRow[];
  totalCount: number;
  filterLabel?: string;
  backHref: string;
  backLabel: string;
};

export function AcquiredRegulatoryRows({
  title,
  description,
  disclaimer,
  rows,
  totalCount,
  filterLabel,
  backHref,
  backLabel,
}: AcquiredRegulatoryRowsProps) {
  return (
    <main className="mx-auto max-w-6xl px-6 py-12">
      <div className="mb-8">
        <Link href={backHref} className="text-sm font-medium text-blue-700 hover:underline">
          ← {backLabel}
        </Link>
        <p className="mt-6 text-sm font-semibold uppercase tracking-wide text-slate-500">Acquired regulatory evidence</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">{title}</h1>
        <p className="mt-3 max-w-3xl text-base leading-7 text-slate-700">{description}</p>
        <p className="mt-4 max-w-3xl rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium leading-6 text-amber-950">
          {disclaimer}
        </p>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-slate-600">
        <span className="font-semibold text-slate-900">{rows.length} of {totalCount} acquired rows</span>
        {filterLabel ? <span className="rounded-full bg-slate-100 px-3 py-1">Filter: {filterLabel}</span> : null}
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-600">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">Case / citation ID</th>
              <th scope="col" className="px-4 py-3 font-semibold">Name</th>
              <th scope="col" className="px-4 py-3 font-semibold">Status</th>
              <th scope="col" className="px-4 py-3 font-semibold">Source note</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.id} className="align-top">
                <td className="whitespace-nowrap px-4 py-4 font-mono text-xs text-slate-900">{row.id}</td>
                <td className="px-4 py-4 text-slate-900">
                  <div className="font-medium">{row.name || 'Not provided'}</div>
                  {row.location || row.date ? (
                    <div className="mt-1 text-xs text-slate-500">
                      {[row.location, row.date].filter(Boolean).join(' · ')}
                    </div>
                  ) : null}
                </td>
                <td className="whitespace-nowrap px-4 py-4 font-medium text-slate-700">{row.status}</td>
                <td className="max-w-xl px-4 py-4 text-slate-600">
                  <p>{row.sourceNote}</p>
                  <a href={row.sourceUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-medium text-blue-700 hover:underline">
                    Official source
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
