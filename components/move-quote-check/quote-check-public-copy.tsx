import {
  CONSUMER_QUESTIONS,
  QUOTE_CHECK_FAQ,
} from '@/lib/move-quote-check/consumer-questions';

/**
 * Server-rendered landing copy. Visible before an estimate is pasted.
 * Report results stay in the browser and are not given their own URLs.
 */
export function QuoteCheckPublicCopy({ compare = false }: { compare?: boolean }) {
  return (
    <div className="mb-8 mt-10 min-w-0 max-w-3xl space-y-8 break-words text-sm leading-relaxed text-foreground">
      <section aria-labelledby="quote-check-questions">
        <h2 id="quote-check-questions" className="text-xl font-semibold tracking-tight">
          Five questions before you book
        </h2>
        <ol className="mt-3 list-decimal space-y-3 pl-5">
          {CONSUMER_QUESTIONS.map((item) => (
            <li key={item.id}>
              <p className="font-semibold">{item.question}</p>
              <p className="text-muted-foreground">{item.inspects}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="quote-check-inspects">
        <h2 id="quote-check-inspects" className="text-xl font-semibold tracking-tight">
          What Quote Check inspects
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-muted-foreground">
          <li>Exact USDOT or MC match to a public FMCSA record. A company name alone is not a match.</li>
          <li>Whether that record shows active or inactive authority, and a carrier role, a broker role, or both.</li>
          <li>Complaint counts when the matched record includes them.</li>
          <li>Price per cubic foot from the written total and the cubic feet on the estimate.</li>
          <li>Deposit percent, the refund window, valuation, the delivery window, and named extra fees.</li>
          <li>A waived in-home survey, a missing itemized inventory, and non-binding terms that can change the price.</li>
          {compare ? (
            <li>
              A side-by-side of price per cubic foot, the upfront deposit gap, payment-method dispute leverage, and
              the most due at delivery. The federal 110% rule is used only for an interstate non-binding estimate.
            </li>
          ) : null}
        </ul>
      </section>

      <section aria-labelledby="quote-check-faq">
        <h2 id="quote-check-faq" className="text-xl font-semibold tracking-tight">
          Questions people ask
        </h2>
        <dl className="mt-3 space-y-4">
          {QUOTE_CHECK_FAQ.map((item) => (
            <div key={item.question}>
              <dt className="font-semibold">{item.question}</dt>
              <dd className="mt-1 text-muted-foreground">{item.answer}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
