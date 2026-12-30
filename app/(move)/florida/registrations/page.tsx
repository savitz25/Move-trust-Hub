import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { FloridaFdacsRegistrationList } from '@/components/intelligence/FloridaFdacsRegistrationList';
import { FDACS_LIST_GRAIN } from '@/lib/intelligence/florida-fdacs-routes';
import { getFloridaFdacsList } from '@/lib/intelligence/florida-fdacs-list';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';
import { hasAnySearchParam } from '@/lib/seo/search-params';

export const dynamic = 'force-dynamic';

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Active filter query. The canonical URL stays /florida/registrations. */
const ACTIVE_STATUS_SEARCH = 'status=active';

function searchValue(search: string): string {
  const eq = search.indexOf('=');
  return eq === -1 ? search : search.slice(eq + 1);
}

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const params = await searchParams;
  const status = first(params.status);
  const active = status === searchValue(ACTIVE_STATUS_SEARCH);
  return buildMovePageMetadata({
    title: active ? 'Florida FDACS mover registrations recorded as active' : 'Florida FDACS mover registrations',
    description: active
      ? `FDACS intrastate mover registrations recorded as active when last checked. ${FDACS_LIST_GRAIN}`
      : `Stored FDACS intrastate mover registrations. ${FDACS_LIST_GRAIN}`,
    path: '/florida/registrations',
    noIndex: hasAnySearchParam(params),
  });
}

export default async function FloridaFdacsRegistrationsPage({ searchParams }: PageProps) {
  const status = first((await searchParams).status);
  const active = status === searchValue(ACTIVE_STATUS_SEARCH);
  if (status && !active) notFound();
  const list = await getFloridaFdacsList(
    active ? 'florida_fdacs_im_active_registrations' : 'florida_fdacs_im_registrations',
  );
  return <FloridaFdacsRegistrationList list={list} />;
}
