import type { Metadata } from 'next';
import { StateMeasureListPage } from '@/components/intelligence/StateMeasureListPage';
import { STATE_MEASURE_LISTS } from '@/lib/intelligence/state-measure-lists';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

const list = STATE_MEASURE_LISTS.ma_dpu_hhg_certificate_identities;

export function generateMetadata(): Metadata {
  return buildMovePageMetadata({
    title: `${list.title} | MoveTrustHub`,
    description: list.description,
    path: list.path,
  });
}

export default function MassachusettsCertificateListPage() {
  return <StateMeasureListPage list={list} />;
}
