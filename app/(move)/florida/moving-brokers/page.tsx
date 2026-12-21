import type { Metadata } from 'next';
import { FloridaFdacsRegistrationList } from '@/components/intelligence/FloridaFdacsRegistrationList';
import { FDACS_LIST_GRAIN } from '@/lib/intelligence/florida-fdacs-routes';
import { getFloridaFdacsList } from '@/lib/intelligence/florida-fdacs-list';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return buildMovePageMetadata({
    title: 'Active Florida FDACS moving-broker registrations',
    description: `Active stored FDACS moving-broker registrations. ${FDACS_LIST_GRAIN}`,
    path: '/florida/moving-brokers',
  });
}

export default async function FloridaFdacsMovingBrokersPage() {
  const list = await getFloridaFdacsList('florida_fdacs_mb_active_registrations');
  return <FloridaFdacsRegistrationList list={list} />;
}
