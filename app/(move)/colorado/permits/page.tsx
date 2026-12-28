import type { Metadata } from 'next';
import { StateRosterListing } from '@/components/intelligence/StateRosterListing';
import {
  coloradoPermitListing,
  coloradoUnknownPermitListing,
  parseColoradoPermitListingStatus,
} from '@/lib/intelligence/colorado-permit-listings';
import { STATE_LISTING_GRAIN } from '@/lib/intelligence/state-roster-listing';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';
import { hasAnySearchParam } from '@/lib/seo/search-params';

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const params = await searchParams;
  const rawStatus = Array.isArray(params.status) ? params.status[0] : params.status;
  const status = parseColoradoPermitListingStatus(rawStatus);
  const model = status === 'unknown' ? coloradoUnknownPermitListing() : coloradoPermitListing(status);
  return buildMovePageMetadata({
    title: model.title,
    description: STATE_LISTING_GRAIN,
    path: '/colorado/permits',
    noIndex: hasAnySearchParam(params),
  });
}

export default async function ColoradoPermitListingsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const status = parseColoradoPermitListingStatus((await searchParams).status);
  const model = status === 'unknown' ? coloradoUnknownPermitListing() : coloradoPermitListing(status);
  return <StateRosterListing model={model} />;
}
