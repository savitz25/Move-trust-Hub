import type { Metadata } from 'next';
import { FloridaFdacsRegistrationList } from '@/components/intelligence/FloridaFdacsRegistrationList';
import { FDACS_LIST_GRAIN } from '@/lib/intelligence/florida-fdacs-routes';
import { getFloridaFdacsList } from '@/lib/intelligence/florida-fdacs-list';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return buildMovePageMetadata({
    title: 'Florida FDACS moving-broker registrations recorded as active',
    description: `FDACS moving-broker registrations recorded as active when last checked. ${FDACS_LIST_GRAIN}`,
    path: '/florida/moving-brokers',
  });
}

export default async function FloridaFdacsMovingBrokersPage() {
  const list = await getFloridaFdacsList('florida_fdacs_mb_active_registrations');
  return <FloridaFdacsRegistrationList list={list} />;
}
