import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { FloridaFdacsRegistrationList } from '@/components/intelligence/FloridaFdacsRegistrationList';
import { FDACS_LIST_GRAIN } from '@/lib/intelligence/florida-fdacs-routes';
import { getFloridaFdacsList } from '@/lib/intelligence/florida-fdacs-list';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

export const dynamic = 'force-dynamic';

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const status = first((await searchParams).status);
  const active = status === 'active';
  return buildMovePageMetadata({
    title: active ? 'Active Florida FDACS mover registrations' : 'Florida FDACS mover registrations',
    description: active
      ? `Active stored FDACS intrastate mover registrations. ${FDACS_LIST_GRAIN}`
      : `Stored FDACS intrastate mover registrations. ${FDACS_LIST_GRAIN}`,
    path: active ? '/florida/registrations?status=active' : '/florida/registrations',
  });
}

export default async function FloridaFdacsRegistrationsPage({ searchParams }: PageProps) {
  const status = first((await searchParams).status);
  if (status && status !== 'active') notFound();
  const list = await getFloridaFdacsList(
    status === 'active' ? 'florida_fdacs_im_active_registrations' : 'florida_fdacs_im_registrations',
  );
  return <FloridaFdacsRegistrationList list={list} />;
}
