import type { Metadata } from 'next';
import { StateMeasureListPage } from '@/components/intelligence/StateMeasureListPage';
import { STATE_MEASURE_LISTS } from '@/lib/intelligence/state-measure-lists';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

const list = STATE_MEASURE_LISTS.nv_nta_hhg_cpcn_identities;

export function generateMetadata(): Metadata {
  return buildMovePageMetadata({
    title: `${list.title} | MoveTrustHub`,
    description: list.description,
    path: list.path,
  });
}

export default function NevadaCpcnListPage() {
  return <StateMeasureListPage list={list} />;
}
