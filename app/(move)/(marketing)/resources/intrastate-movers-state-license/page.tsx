import Link from "next/link";
import { ArticleSchema } from "@/components/resources/article-schema";
import { GuideFooter } from "@/components/resources/guide-footer";
import { buildResourceMetadata } from "@/lib/seo/resource-metadata";
import {
  STATE_LICENSE_ROWS,
  UNCONFIRMED_AGENCY_LABEL,
} from "./state-license-data";

const PATH = "/resources/intrastate-movers-state-license";
const TITLE = "Intrastate movers: how to check a mover's state license";
const DESCRIPTION =
  "A state-by-state guide to household-goods mover licensing agencies, official lookups, and Move Trust Hub state research pages.";

export const metadata = buildResourceMetadata(PATH, TITLE, DESCRIPTION);

export default function IntrastateMoverStateLicenseGuide() {
  return (
    <>
      <ArticleSchema title={TITLE} description={DESCRIPTION} path={PATH} />
      <main className="container mx-auto max-w-6xl px-4 py-10">
        <Link
          href="/resources"
          className="text-sm text-primary hover:underline"
        >
          ← Back to all resources
        </Link>

        <header className="mt-4 max-w-3xl">
          <p className="text-sm font-medium uppercase tracking-wide text-primary">
            State license guide
          </p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight">
            {TITLE}
          </h1>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
            Start with the state agency for a move that begins and ends in one
            state. The table uses regulatory information already recorded in
            Move Trust Hub&apos;s state modules and the August 21, 2026 matrix.
            When that source does not support a yes-or-no claim, the row says
            so.
          </p>
          <p className="mt-3 text-sm text-muted-foreground">
            Each row uses the date recorded on its checked-in source. Newer
            state modules and state pages are used ahead of the August 21, 2026
            matrix.
          </p>
        </header>

        <section
          className="mt-8 grid gap-4 md:grid-cols-2"
          aria-labelledby="authority-heading"
        >
          <h2 id="authority-heading" className="sr-only">
            State and federal authority
          </h2>
          <p className="rounded-xl border bg-card p-5 text-sm leading-relaxed">
            A state household-goods license or permit applies to moves that stay
            within that state; it is not FMCSA interstate operating authority.
          </p>
          <p className="rounded-xl border bg-card p-5 text-sm leading-relaxed">
            FMCSA interstate authority applies to state-to-state moves and does
            not replace a state license or permit when an in-state move requires
            one.
          </p>
        </section>

        <section className="mt-10" aria-labelledby="state-table-heading">
          <div className="max-w-3xl">
            <h2
              id="state-table-heading"
              className="text-2xl font-semibold tracking-tight"
            >
              State-by-state sources
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              “Not yet confirmed by MoveTrustHub” means the checked-in source
              does not support a yes-or-no claim. An unconfirmed agency is not
              named. A source link is a research aid, not an endorsement. You
              decide.
            </p>
          </div>

          <div className="mt-5 overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
              <thead className="bg-muted/60">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    State
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    In-state HHG license or authority?
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Agency recorded by the site
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Official source
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Move Trust Hub lookup
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Recorded date
                  </th>
                </tr>
              </thead>
              <tbody>
                {STATE_LICENSE_ROWS.map((state) => (
                  <tr key={state.code} className="border-t align-top">
                    <th
                      scope="row"
                      className="whitespace-nowrap px-4 py-3 font-medium"
                    >
                      {state.name}{" "}
                      <span className="text-muted-foreground">
                        ({state.code})
                      </span>
                    </th>
                    <td className="px-4 py-3 text-muted-foreground">
                      {state.requirement}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {state.agency ?? UNCONFIRMED_AGENCY_LABEL}
                    </td>
                    <td className="px-4 py-3">
                      {state.officialLookup ? (
                        <a
                          href={state.officialLookup}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-primary hover:underline"
                        >
                          Open official source ↗
                        </a>
                      ) : (
                        <span className="text-muted-foreground">
                          No official lookup recorded
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {state.siteLookup ? (
                        <Link
                          href={state.siteLookup.href}
                          className="font-medium text-primary hover:underline"
                        >
                          {state.siteLookup.label}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {state.recordedDate}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section
          className="mt-10 rounded-xl border bg-muted/30 p-6"
          aria-labelledby="next-checks-heading"
        >
          <h2 id="next-checks-heading" className="text-xl font-semibold">
            Check the mover and the quote
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
            For an interstate move, use Verify DOT to inspect the federal
            record. Use Move Quote Check to review deposit, valuation, packing,
            and other written-estimate terms.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              href="/verify-dot"
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            >
              Verify DOT
            </Link>
            <Link
              href="/tools/move-quote-check"
              className="rounded-lg border bg-background px-4 py-2 text-sm font-medium"
            >
              Move Quote Check
            </Link>
          </div>
        </section>

        <GuideFooter
          relatedSlugs={[
            "fmcsa",
            "how-to-choose",
            "scams",
            "carrier-vs-broker",
          ]}
        />
      </main>
    </>
  );
}
