import type { Metadata } from 'next';
import { FloridaFdacsRegistrationList } from '@/components/intelligence/FloridaFdacsRegistrationList';
import { FDACS_LIST_GRAIN } from '@/lib/intelligence/florida-fdacs-routes';
import { getFloridaFdacsList } from '@/lib/intelligence/florida-fdacs-list';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return buildMovePageMetadata({
    title: 'Florida FDACS verified state-to-profile links',
    description: `Verified links between FDACS intrastate mover registrations and research profiles. A link is not an endorsement. ${FDACS_LIST_GRAIN}`,
    path: '/florida/verified-links',
  });
}

export default async function FloridaFdacsVerifiedLinksPage() {
  const list = await getFloridaFdacsList('florida_fdacs_verified_identity_links');
  return <FloridaFdacsRegistrationList list={list} />;
}
