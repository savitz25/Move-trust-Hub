import React from 'react';
import type { Company } from '@/types';
import {
  BEFORE_YOU_BOOK_SUBTITLE,
  BEFORE_YOU_BOOK_TITLE,
  beforeYouBookVerifyHref,
  buildBeforeYouBook,
} from '@/lib/company/before-you-book';

export function BeforeYouBook({ company }: { company: Company }) {
  const model = buildBeforeYouBook(company);
  const verifyHref =
    model.rows.find((row) => row.id === 'usdot-identity')?.value === 'Matched'
      ? beforeYouBookVerifyHref(company)
      : null;

  return (
    <section
      className="mt-4 rounded-xl border border-border bg-[#FAFBFC] px-3 py-3 sm:px-4"
      aria-labelledby="before-you-book-heading"
      data-before-you-book
    >
      <h2 id="before-you-book-heading" className="text-base font-semibold text-[#0A2540]">
        {BEFORE_YOU_BOOK_TITLE}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{BEFORE_YOU_BOOK_SUBTITLE}</p>
      <dl className="mt-3 divide-y divide-border/80">
        {model.rows.map((row) => (
          <div key={row.id} className="grid gap-1 py-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-3" data-before-you-book-row={row.id}>
            <dt className="text-sm font-medium text-[#0A2540]">{row.label}</dt>
            <dd className="min-w-0 text-sm leading-relaxed text-[#1E293B]">
              <span className="font-semibold" data-before-you-book-value>
                {row.value}
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{row.detail}</span>
              {row.href ? (
                <a
                  className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-2 hover:underline"
                  href={row.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {row.hrefLabel}
                </a>
              ) : null}
              {row.id === 'usdot-identity' && verifyHref ? (
                <a
                  className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-2 hover:underline sm:ml-4"
                  href={verifyHref}
                >
                  Look up this USDOT
                </a>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
