'use client';

import { Input } from '@/components/ui/input';
import {
  COST_RANGE_DISCLAIMER,
  COST_RANGE_NOT_BINDING,
  COST_RANGE_PROMPT,
  COST_RANGE_UNPLACED,
  estimateMoveCostRange,
  formatCostRange,
  hasCompleteZipPair,
} from '@/lib/moving-calculator/cost-range';
import { useCalculatorStore } from '@/store/calculator-store';

type CostRangeEstimateProps = {
  volumeCuFt: number;
};

const milesFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function CostRangeEstimate({ volumeCuFt }: CostRangeEstimateProps) {
  const pickupZip = useCalculatorStore((state) => state.pickupZip);
  const deliveryZip = useCalculatorStore((state) => state.deliveryZip);
  const setPickupZip = useCalculatorStore((state) => state.setPickupZip);
  const setDeliveryZip = useCalculatorStore((state) => state.setDeliveryZip);
  const estimate = estimateMoveCostRange(volumeCuFt, pickupZip, deliveryZip);
  const unplaced = !estimate && volumeCuFt > 0 && hasCompleteZipPair(pickupZip, deliveryZip);

  return (
    <div className="rounded-xl border bg-muted/30 p-3 space-y-3" data-cost-estimate>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Pickup ZIP
          </span>
          <Input
            value={pickupZip}
            onChange={(event) => setPickupZip(event.target.value)}
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="postal-code"
            maxLength={5}
            placeholder="10001"
            aria-invalid={unplaced || undefined}
            className="h-9 px-2.5 tabular-nums"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Delivery ZIP
          </span>
          <Input
            value={deliveryZip}
            onChange={(event) => setDeliveryZip(event.target.value)}
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="postal-code"
            maxLength={5}
            placeholder="90001"
            aria-invalid={unplaced || undefined}
            className="h-9 px-2.5 tabular-nums"
          />
        </label>
      </div>

      <div aria-live="polite" aria-atomic="true">
        {estimate ? (
          <div data-cost-range data-cost-band={estimate.bandId}>
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Estimated cost range
            </p>
            <p
              className="text-2xl font-bold tabular-nums tracking-tight"
              data-cost-low={estimate.lowDollars}
              data-cost-high={estimate.highDollars}
            >
              {formatCostRange(estimate.lowDollars, estimate.highDollars)}
            </p>
            <p className="text-xs text-muted-foreground mt-1" data-cost-distance>
              {estimate.miles === null
                ? 'Route to or from Hawaii, Alaska, or a U.S. territory. Not road mileage.'
                : estimate.miles < 1
                  ? 'Pickup and delivery are in the same ZIP area.'
                  : `About ${milesFormat.format(estimate.miles)} ${estimate.miles === 1 ? 'mile' : 'miles'} straight-line between ZIP areas.`}
            </p>
            <p className="text-xs text-muted-foreground">{estimate.summary}</p>
            <p className="text-xs text-muted-foreground">{COST_RANGE_NOT_BINDING}</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground" data-cost-prompt>
            {unplaced ? COST_RANGE_UNPLACED : COST_RANGE_PROMPT}
          </p>
        )}
      </div>

      <p className="text-[11px] text-muted-foreground">{COST_RANGE_DISCLAIMER}</p>
    </div>
  );
}
