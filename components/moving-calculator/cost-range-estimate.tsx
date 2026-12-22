'use client';

import { Input } from '@/components/ui/input';
import {
  COST_RANGE_DISCLAIMER,
  COST_RANGE_NOT_BINDING,
  COST_RANGE_PROMPT,
  estimateMoveCostRange,
  formatCostRange,
} from '@/lib/moving-calculator/cost-range';
import { useCalculatorStore } from '@/store/calculator-store';

type CostRangeEstimateProps = {
  volumeCuFt: number;
};

export function CostRangeEstimate({ volumeCuFt }: CostRangeEstimateProps) {
  const pickupZip = useCalculatorStore((state) => state.pickupZip);
  const deliveryZip = useCalculatorStore((state) => state.deliveryZip);
  const setPickupZip = useCalculatorStore((state) => state.setPickupZip);
  const setDeliveryZip = useCalculatorStore((state) => state.setDeliveryZip);
  const estimate = estimateMoveCostRange(volumeCuFt, pickupZip, deliveryZip);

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
            autoComplete="postal-code"
            maxLength={5}
            placeholder="10001"
            aria-label="Pickup ZIP"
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
            autoComplete="postal-code"
            maxLength={5}
            placeholder="90001"
            aria-label="Delivery ZIP"
            className="h-9 px-2.5 tabular-nums"
          />
        </label>
      </div>

      {estimate ? (
        <div data-cost-range data-cost-band={estimate.bandId}>
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Estimated Cost Range
          </p>
          <p
            className="text-2xl font-bold tabular-nums tracking-tight"
            data-cost-low={estimate.lowDollars}
            data-cost-high={estimate.highDollars}
          >
            {formatCostRange(estimate.lowDollars, estimate.highDollars)}
          </p>
          <p className="text-xs text-muted-foreground mt-1">{estimate.summary}</p>
          <p className="text-xs text-muted-foreground">{COST_RANGE_NOT_BINDING}</p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground" data-cost-prompt>
          {COST_RANGE_PROMPT}
        </p>
      )}

      <p className="text-[11px] text-muted-foreground">{COST_RANGE_DISCLAIMER}</p>
    </div>
  );
}
