import { StateCountyLinks } from '@/components/local-movers/state-county-links';
import { StateMoverLinks } from '@/components/seo/mover-links';
import { parameterUrlRobots } from '@/components/seo/mover-link-rules';
import type { Metadata } from 'next';
import { VirginiaMoveIntelligence } from '@/components/intelligence/VirginiaMoveIntelligence';
import { getVirginiaMoveIntelligence } from '@/lib/virginia-intelligence/load';
import { VIRGINIA_INTELLIGENCE_GATE } from '@/lib/virginia-intelligence/publication';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

export const dynamic = 'force-dynamic';

type PageProps = { searchParams: Promise<{ authority?: string }> };

/** A URL with parameters keeps the clean canonical and stays out of the index. */
export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  return buildMovePageMetadata({
    title: VIRGINIA_INTELLIGENCE_GATE.title,
    description: VIRGINIA_INTELLIGENCE_GATE.description,
    path: VIRGINIA_INTELLIGENCE_GATE.path,
    ...parameterUrlRobots(await searchParams),
  });
}

export default async function VirginiaMoveIntelligencePage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const payload = await getVirginiaMoveIntelligence(sp.authority);
  return (
    <>
      <VirginiaMoveIntelligence payload={payload} />
      <StateMoverLinks stateSlug="virginia" stateName="Virginia" />
      <StateCountyLinks stateSlug="virginia" stateName="Virginia" />
    </>
  );
}
