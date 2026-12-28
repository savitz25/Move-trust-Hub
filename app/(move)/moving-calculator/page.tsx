import type { Metadata } from 'next';
import Link from 'next/link';
import { MovingCalculatorLoader } from '@/components/moving-calculator/moving-calculator-loader';
import { CalculatorPageFooter } from '@/components/moving-calculator/calculator-page-footer';
import { CalculatorPageShell } from '@/components/calculators/calculator-page-shell';
import { calculatorFaqItems } from '@/lib/seo/schemas';
import { hasAnySearchParam } from '@/lib/seo/search-params';

// Allow searchParams soft-nav / prefill from homepage (?fromZip&preset=…).
// force-static + client query strings caused production ChunkLoadError on SPA transitions.
export const dynamic = 'force-dynamic';

const METHODOLOGY = [
  'Room-by-room mode uses industry-standard cubic-foot volumes for common furniture, appliances, and box counts (editorial inventory model — not FMCSA price data).',
  'Weight is estimated at 7 pounds per cubic foot — a widely used household-goods average for interstate quoting.',
  'Truck size, crew size, and loading-time brackets are derived from total cubic footage tiers used by van-line planners.',
  'Example: a 2BR apartment often lands near 1,200–1,600 cu ft (~8,400–11,200 lbs at 7 lb/cu ft) before specialty items — export the inventory so every carrier prices the same documented volume.',
  'Pair this estimate with county cost ranges and interstate route guides for planning context, then verify licensing on FMCSA.',
  'The optional cost range multiplies cubic feet by a per-cubic-foot rate for the straight-line distance between the pickup and delivery ZIP areas, then shows a range from 1.5 to 2.4 times that figure. Moves between the mainland and Hawaii, Alaska, or a U.S. territory use a separate island rate. It is an independent research estimate, not a quote.',
  'Move Trust Hub is an independent directory — calculator results are estimates only, not binding quotes or paid lead offers.',
];

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const params = await searchParams;
  return {
    robots: hasAnySearchParam(params)
      ? { index: false, follow: true }
      : { index: true, follow: true },
  };
}

function safeRouteGuide(guide: string | undefined): string | null {
  if (!guide) return null;
  return /^\/resources\/routes\/[a-z0-9-]+$/.test(guide) ? guide : null;
}

export default async function MovingCalculatorPage({
  searchParams,
}: {
  searchParams: Promise<{ guide?: string; from?: string; to?: string }>;
}) {
  const params = await searchParams;
  const guide = safeRouteGuide(typeof params.guide === 'string' ? params.guide : undefined);
  const from = typeof params.from === 'string' ? params.from.trim().slice(0, 80) : '';
  const to = typeof params.to === 'string' ? params.to.trim().slice(0, 80) : '';
  return (
    <CalculatorPageShell
      wide
      title="Free Moving Calculator — Cubic Feet, Weight & Truck Size"
      description="Build a room-by-room moving inventory and instantly estimate total cubic footage, household-goods weight, and recommended truck size before you compare FMCSA-licensed interstate movers."
      methodology={METHODOLOGY}
      faq={calculatorFaqItems}
      breadcrumbs={[
        { label: 'Home', href: '/' },
        { label: 'Moving Calculator' },
      ]}
    >
      {guide ? (
        <p className="mb-4 text-sm text-[#1E293B]">
          {from && to ? <>Planning {from} to {to}. </> : null}
          <Link href={guide} className="font-medium text-primary underline underline-offset-2">
            Open the matching route guide
          </Link>
        </p>
      ) : null}
      <MovingCalculatorLoader />
      <CalculatorPageFooter />
    </CalculatorPageShell>
  );
}