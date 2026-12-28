import { notFound, permanentRedirect } from 'next/navigation';
import { getMovingCompanyBySlug } from '@/lib/reviews/companies';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';
import {
  getCompanyBySlugOrUsdotFromDb,
  getCompanySlugById,
} from '@/lib/supabase/queries/companies';

type Props = {
  params: Promise<{ slug: string }>;
};

/**
 * Directory profile for this /company/{slug} URL.
 * A community review row is not a match unless it points at a directory profile.
 */
async function matchingDirectorySlug(slug: string): Promise<string | null> {
  const direct = await getCompanyBySlugOrUsdotFromDb(slug);
  if (direct?.slug) return direct.slug;

  const review = await getMovingCompanyBySlug(slug);
  if (!review) return null;

  if (review.legacy_company_id) {
    const legacySlug = await getCompanySlugById(review.legacy_company_id);
    if (legacySlug) {
      const linked = await getCompanyBySlugOrUsdotFromDb(legacySlug);
      return linked?.slug || legacySlug;
    }
  }

  if (review.slug && review.slug !== slug) {
    const byReviewSlug = await getCompanyBySlugOrUsdotFromDb(review.slug);
    if (byReviewSlug?.slug) return byReviewSlug.slug;
  }

  return null;
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const directorySlug = await matchingDirectorySlug(slug);
  if (!directorySlug) {
    return buildMovePageMetadata({
      title: 'Carrier Not Found',
      description: 'This community review profile could not be found on Move Trust Hub.',
      path: `/company/${slug}`,
      noIndex: true,
    });
  }

  return buildMovePageMetadata({
    title: 'Carrier profile',
    description: 'Directory profile on Move Trust Hub. Independent directory — verify FMCSA licensing before you book.',
    path: `/companies/${directorySlug}`,
    noIndex: true,
  });
}

export default async function CompanyReviewProfilePage({ params }: Props) {
  const { slug } = await params;
  const directorySlug = await matchingDirectorySlug(slug);
  if (!directorySlug) notFound();
  permanentRedirect(`/companies/${directorySlug}`);
}
