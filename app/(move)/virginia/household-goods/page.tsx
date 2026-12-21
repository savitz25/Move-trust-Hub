import type { Metadata } from 'next';
import { StateRosterListing } from '@/components/intelligence/StateRosterListing';
import { STATE_LISTING_GRAIN } from '@/lib/intelligence/state-roster-listing';
import { virginiaHouseholdGoodsListings } from '@/lib/intelligence/virginia-household-goods-listings';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

const model = virginiaHouseholdGoodsListings();

export function generateMetadata(): Metadata {
  return buildMovePageMetadata({
    title: model.title,
    description: STATE_LISTING_GRAIN,
    path: model.path,
  });
}

export default function VirginiaHouseholdGoodsListingsPage() {
  return <StateRosterListing model={model} />;
}
