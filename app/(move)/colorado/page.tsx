import { StateCountyLinks } from '@/components/local-movers/state-county-links';
import { StateMoverLinks } from '@/components/seo/mover-links';
import { parameterUrlRobots } from '@/components/seo/mover-link-rules';
import type { Metadata } from 'next';
import { ColoradoMoveIntelligence } from '@/components/intelligence/ColoradoMoveIntelligence';
import { getColoradoMoveIntelligence } from '@/lib/colorado-intelligence/load';
import { COLORADO_INTELLIGENCE_GATE } from '@/lib/colorado-intelligence/publication';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

export const dynamic = 'force-dynamic';

type PageProps = { searchParams: Promise<{ permit?: string }> };

/** A URL with parameters keeps the clean canonical and stays out of the index. */
export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  return buildMovePageMetadata({
    title: COLORADO_INTELLIGENCE_GATE.title,
    description: COLORADO_INTELLIGENCE_GATE.description,
    path: COLORADO_INTELLIGENCE_GATE.path,
    ...parameterUrlRobots(await searchParams),
  });
}

export default async function ColoradoMoveIntelligencePage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const payload = await getColoradoMoveIntelligence(sp.permit);
  return (
    <>
      <ColoradoMoveIntelligence payload={payload} />
      <StateMoverLinks stateSlug="colorado" stateName="Colorado" />
      <StateCountyLinks stateSlug="colorado" stateName="Colorado" />
    </>
  );
}
