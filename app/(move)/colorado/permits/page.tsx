import type { Metadata } from 'next';
import { StateRosterListing } from '@/components/intelligence/StateRosterListing';
import {
  coloradoPermitListing,
  coloradoUnknownPermitListing,
  parseColoradoPermitListingStatus,
} from '@/lib/intelligence/colorado-permit-listings';
import { STATE_LISTING_GRAIN } from '@/lib/intelligence/state-roster-listing';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}): Promise<Metadata> {
  const status = parseColoradoPermitListingStatus((await searchParams).status);
  const model = status === 'unknown' ? coloradoUnknownPermitListing() : coloradoPermitListing(status);
  return buildMovePageMetadata({
    title: model.title,
    description: STATE_LISTING_GRAIN,
    path: model.path,
    noIndex: status !== 'active',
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
