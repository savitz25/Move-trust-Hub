import type { Metadata } from 'next';
import { WashingtonDirectoryList } from '@/components/intelligence/WashingtonDirectoryList';
import {
  WASHINGTON_DIRECTORY_GRAIN,
  washingtonDirectoryListing,
} from '@/lib/intelligence/washington-directory-listings';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

const model = washingtonDirectoryListing();

export function generateMetadata(): Metadata {
  return buildMovePageMetadata({
    title: model.title,
    description: WASHINGTON_DIRECTORY_GRAIN,
    path: model.path,
  });
}

export default function WashingtonDirectoryPage() {
  return <WashingtonDirectoryList model={model} />;
}
