import type { Metadata } from 'next';
import { StateRosterListing } from '@/components/intelligence/StateRosterListing';
import { STATE_LISTING_GRAIN } from '@/lib/intelligence/state-roster-listing';
import { virginiaPropertyCarrierListings } from '@/lib/intelligence/virginia-property-listings';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

const model = virginiaPropertyCarrierListings();

export function generateMetadata(): Metadata {
  return buildMovePageMetadata({
    title: model.title,
    description: STATE_LISTING_GRAIN,
    path: model.path,
  });
}

export default function VirginiaPropertyCarrierListingsPage() {
  return <StateRosterListing model={model} />;
}
