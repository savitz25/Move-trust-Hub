import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import {
  QUOTE_SPOTLIGHT_CAPTION,
  QUOTE_SPOTLIGHT_EXAMPLE_FLAG,
  QUOTE_SPOTLIGHT_EXAMPLE_LABEL,
} from '@/lib/home/quote-spotlight-copy';

/**
 * High-contrast spotlight for visitors who already hold a written estimate.
 * Sits after the four doors. Research only: no lead form, no ranking.
 */
export function HomeQuoteCheckSpotlight() {
  return (
    <section
      id="already-have-a-quote"
      aria-labelledby="quote-spotlight-heading"
      className="bg-[#0A2540] text-white"
      data-home-quote-spotlight
    >
      <div className="move-section-inner grid items-center gap-8 py-10 sm:py-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-orange-300">
            Already have a quote?
          </p>
          <h2
            id="quote-spotlight-heading"
            className="mt-2 max-w-2xl text-2xl font-semibold tracking-tight sm:text-3xl"
          >
            Check a moving estimate before you sign or pay a deposit
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/80 sm:text-base">
            Paste or upload a written estimate. Move Quote Check flags what to ask about: the
            estimate type, the USDOT number, broker or carrier role, inventory detail, and the
            deposit. It does not rate the company.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              prefetch={false}
              href="/tools/move-quote-check"
              className="move-cta inline-flex h-11 items-center justify-center rounded-xl px-5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A2540]"
              data-quote-spotlight-primary
            >
              Check my quote
            </Link>
            <Link
              prefetch={false}
              href="/tools/move-quote-check/compare"
              className="inline-flex items-center text-sm font-semibold text-white underline underline-offset-4 hover:text-orange-200"
              data-quote-spotlight-compare
            >
              Have two estimates? Compare them side by side →
            </Link>
          </div>
        </div>

        <figure className="rounded-2xl border border-white/15 bg-white p-5 text-[#0A2540] shadow-lg">
          <figcaption
            className="text-xs font-semibold text-muted-foreground"
            data-quote-spotlight-label
          >
            {QUOTE_SPOTLIGHT_EXAMPLE_LABEL}
          </figcaption>
          <div className="mt-3 flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
            <div>
              <p className="font-semibold" data-quote-spotlight-flag>
                {QUOTE_SPOTLIGHT_EXAMPLE_FLAG}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                Ask for the USDOT number that will appear on the bill of lading, then verify it
                before you pay a deposit.
              </p>
            </div>
          </div>
          <p
            className="mt-4 border-t pt-3 text-xs text-muted-foreground"
            data-quote-spotlight-caption
          >
            {QUOTE_SPOTLIGHT_CAPTION}
          </p>
        </figure>
      </div>
    </section>
  );
}
