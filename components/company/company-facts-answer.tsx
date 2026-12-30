import type { ProfileFactsModel } from '@/components/company/profile-facts-copy';

export function BadgeLegendLink({ className }: { className?: string }) {
  return (
    <p className={className}>
      <a
        href="/about/methodology#badge-legend"
        className="text-sm font-medium text-primary underline underline-offset-2"
      >
        What these labels mean
      </a>
    </p>
  );
}

/**
 * Server-rendered plain answer. Facts for this company only.
 */
export function CompanyFactsAnswer({ facts }: { facts: ProfileFactsModel }) {
  return (
    <section
      className="mt-4 rounded-xl border border-[#0A2540]/15 bg-[#F7F9FB] px-4 py-3 text-[#1E293B]"
      data-company-facts="answer"
      aria-label="Company record"
    >
      <p className="text-base leading-relaxed">{facts.paragraph}</p>
      <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div>
          <dt className="inline font-medium text-[#0A2540]">USDOT: </dt>
          <dd className="inline">{facts.usdot ?? 'Not on record'}</dd>
        </div>
        <div>
          <dt className="inline font-medium text-[#0A2540]">MC: </dt>
          <dd className="inline">{facts.mc ?? 'Not on record'}</dd>
        </div>
        <div>
          <dt className="inline font-medium text-[#0A2540]">Safety rating: </dt>
          <dd className="inline">{facts.safetyRating}</dd>
        </div>
        <div>
          <dt className="inline font-medium text-[#0A2540]">Insurance on file: </dt>
          <dd className="inline">
            {facts.insuranceAmounts
              ? facts.insuranceAmounts
              : facts.insuranceOnFile
                ? 'Yes'
                : 'Not on record'}
          </dd>
        </div>
        <div>
          <dt className="inline font-medium text-[#0A2540]">FMCSA complaints: </dt>
          <dd className="inline">
            {facts.complaintCount != null
              ? facts.complaintCount.toLocaleString('en-US')
              : 'Not available'}
          </dd>
        </div>
        {facts.recordChecked ? (
          <div>
            <dt className="inline font-medium text-[#0A2540]">Record checked: </dt>
            <dd className="inline">{facts.recordChecked}</dd>
          </div>
        ) : null}
      </dl>
      {facts.saferUrl ? (
        <p className="mt-3 text-sm">
          <a
            href={facts.saferUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-primary underline underline-offset-2"
          >
            Official FMCSA SAFER record
          </a>
        </p>
      ) : null}
    </section>
  );
}
