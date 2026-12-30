import type { Metadata } from 'next';
import { JsonLd } from '@/lib/seo/json-ld';
import { buildCalculatorSchemaGraph } from '@/lib/seo/schemas';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

export const metadata: Metadata = buildMovePageMetadata({
  title: 'Moving Truck Size & Cost Calculator',
  description:
    'Estimate cubic feet, weight, a truck size, and an interstate cost range from a room-by-room inventory. Free. This is an estimate, not a quote. You decide.',
  path: '/moving-calculator',
});

export default function MovingCalculatorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <JsonLd data={buildCalculatorSchemaGraph()} />
      {children}
    </>
  );
}