import type { Metadata } from 'next';
import { StateRosterListing } from '@/components/intelligence/StateRosterListing';
import { NY_BULLETIN_OBSERVATION_HEADER, newYorkBulletinListings } from '@/lib/intelligence/new-york-bulletin-listings';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

const model = newYorkBulletinListings();

export function generateMetadata(): Metadata {
  return buildMovePageMetadata({
    title: model.title,
    description: NY_BULLETIN_OBSERVATION_HEADER,
    path: model.path,
  });
}

export default function NewYorkBulletinObservationsPage() {
  return <StateRosterListing model={model} />;
}
