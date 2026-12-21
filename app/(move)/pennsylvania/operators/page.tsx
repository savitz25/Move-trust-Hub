import type { Metadata } from 'next';
import { StateRosterListing } from '@/components/intelligence/StateRosterListing';
import { pennsylvaniaOperatorListings } from '@/lib/intelligence/pennsylvania-operator-listings';
import { STATE_LISTING_GRAIN } from '@/lib/intelligence/state-roster-listing';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

const model = pennsylvaniaOperatorListings();

export function generateMetadata(): Metadata {
  return buildMovePageMetadata({
    title: model.title,
    description: STATE_LISTING_GRAIN,
    path: model.path,
  });
}

export default function PennsylvaniaOperatorListingsPage() {
  return <StateRosterListing model={model} />;
}
