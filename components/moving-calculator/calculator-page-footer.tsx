'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { isCalculatorFromPlan } from '@/lib/my-move-plan/calculator-bridge';
import { ReturnToPlanPrimaryButton } from '@/components/moving-calculator/return-to-plan-actions';
import { SaveInventoryToPlanButton } from '@/components/moving-calculator/save-inventory-to-plan';
import { useCalculatorStore } from '@/store/calculator-store';

function CalculatorPageFooterInner() {
  const searchParams = useSearchParams();
  const fromPlan = isCalculatorFromPlan(searchParams);
  const inventory = useCalculatorStore((state) => state.inventory);
  const movePreset = useCalculatorStore((state) => state.movePreset);

  if (fromPlan) {
    return (
      <div className="mt-8 rounded-2xl border border-primary/25 bg-primary/5 p-5 sm:p-6">
        <p className="text-sm text-muted-foreground mb-3">
          Finished updating your inventory? Continue to your Move Report with this load saved for
          comparable estimates.
        </p>
        <ReturnToPlanPrimaryButton
          size="lg"
          className="max-w-md"
          label="Continue to Move Report"
        />
      </div>
    );
  }

  return (
    <div className="mt-8 space-y-4">
      <div className="rounded-xl border bg-card p-5 text-sm text-muted-foreground leading-relaxed">
        <p className="font-medium text-foreground mb-2">Next research steps</p>
        <p className="text-xs mb-3">
          You have a volume estimate — use it to compare written offers fairly. No lead fees, no paid
          placements.
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <Link href="/auto-transport" className="text-primary font-medium hover:underline">
              Auto Transport Calculator
            </Link>{' '}
            — estimate open or enclosed car shipping by ZIP
          </li>
          <li>
            <Link href="/companies" className="text-primary font-medium hover:underline">
              Browse the FMCSA mover directory
            </Link>{' '}
            — independent listings for long-distance research
          </li>
          <li>
            <Link href="/compare" className="text-primary font-medium hover:underline">
              Compare up to four movers side-by-side
            </Link>{' '}
            — licensing and reputation signals in one table
          </li>
          <li>
            <Link href="/verify-dot" className="text-primary font-medium hover:underline">
              Verify a USDOT / MC number
            </Link>{' '}
            — before any deposit
          </li>
          <li>
            <Link href="/local-movers" className="text-primary font-medium hover:underline">
              Local movers by state and county
            </Link>{' '}
            — Local vs Regional honesty rules
          </li>
          <li>
            <Link href="/resources/routes" className="text-primary font-medium hover:underline">
              Interstate route cost &amp; planning guides
            </Link>
          </li>
          <li>
            <SaveInventoryToPlanButton
              inventory={inventory}
              movePreset={movePreset}
              size="sm"
              className="mt-1"
            />
            {inventory.length === 0 ? (
              <span>Add items above, then save this inventory in My Move.</span>
            ) : (
              <span> Saves onto your My Move plan on this device. No account required.</span>
            )}
          </li>
          <li>
            <Link
              href="/about/methodology"
              className="text-primary font-medium hover:underline"
            >
              Trust Center — evidence and vetting, no TrustHub score
            </Link>
          </li>
        </ul>
      </div>
      <p className="text-xs text-muted-foreground text-center">
        Calculator outputs are volume estimates only — not binding quotes from carriers.
      </p>
    </div>
  );
}

export function CalculatorPageFooter() {
  return (
    <Suspense
      fallback={
        <div className="mt-8 rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          Ready to research carriers?
        </div>
      }
    >
      <CalculatorPageFooterInner />
    </Suspense>
  );
}
