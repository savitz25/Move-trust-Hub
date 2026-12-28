import { StateCountyLinks } from '@/components/local-movers/state-county-links';
import { StateMoverLinks } from '@/components/seo/mover-links';
import type { Metadata } from 'next';
import { WashingtonMoveIntelligence } from '@/components/intelligence/WashingtonMoveIntelligence';
import { getWashingtonMoveIntelligenceSnapshot } from '@/lib/washington-intelligence/load';
import { WASHINGTON_INTELLIGENCE_GATE } from '@/lib/washington-intelligence/publication';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return buildMovePageMetadata({
    title: 'Washington Movers, UTC Permits & Household-Goods Intelligence',
    description: WASHINGTON_INTELLIGENCE_GATE.description,
    path: WASHINGTON_INTELLIGENCE_GATE.path,
  });
}

export default async function WashingtonMoveIntelligencePage() {
  const payload = await getWashingtonMoveIntelligenceSnapshot();
  return (
    <>
      <WashingtonMoveIntelligence payload={payload} />
      <StateMoverLinks stateSlug="washington" stateName="Washington" />
      <StateCountyLinks stateSlug="washington" stateName="Washington" />
    </>
  );
}
