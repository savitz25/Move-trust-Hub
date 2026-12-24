'use client';

import { useRouter } from 'next/navigation';
import { BookmarkPlus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { pushCalculatorInventoryIntoPlan } from '@/lib/my-move-plan/calculator-bridge';
import type { MovePresetId } from '@/lib/moving-calculator/move-presets';
import type { InventoryItem } from '@/store/calculator-store';
import { cn } from '@/lib/utils';

/**
 * Save the calculator list onto the device My Move plan. No sign-in.
 * An existing route, shortlist, and quote-check findings stay on that plan.
 */
export function SaveInventoryToPlanButton({
  inventory,
  movePreset = null,
  className,
  size = 'default',
}: {
  inventory: InventoryItem[];
  movePreset?: MovePresetId | string | null;
  className?: string;
  size?: 'default' | 'sm' | 'lg';
}) {
  const router = useRouter();
  if (!Array.isArray(inventory) || inventory.length === 0) return null;

  return (
    <Button
      type="button"
      size={size}
      className={cn('gap-2', className)}
      data-save-inventory="my-move"
      onClick={() => {
        const saved = pushCalculatorInventoryIntoPlan({
          inventory,
          movePreset: (movePreset as MovePresetId | null) ?? null,
        });
        if (!saved) {
          toast.error('Could not save this inventory', {
            description: 'Nothing was saved. Stay here and try again once sign-in has finished.',
          });
          return;
        }
        toast.success('Inventory saved in My Move', {
          description: 'It stays on this device. Sign-in is optional.',
        });
        router.push('/my-move');
      }}
    >
      <BookmarkPlus className="h-4 w-4" aria-hidden />
      Save this inventory in My Move
    </Button>
  );
}
