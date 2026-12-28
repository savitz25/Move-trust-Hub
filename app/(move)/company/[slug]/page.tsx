import { notFound, permanentRedirect } from 'next/navigation';
import { getMovingCompanyBySlug } from '@/lib/reviews/companies';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const company = await getMovingCompanyBySlug(slug);
  if (!company) {
    return buildMovePageMetadata({
      title: 'Carrier Not Found',
      description: 'This community review profile could not be found on Move Trust Hub.',
      path: `/company/${slug}`,
      noIndex: true,
    });
  }

  return buildMovePageMetadata({
    title: `${company.name} Reviews — DOT/MC Profile`,
    description: `${company.name} on Move Trust Hub. Independent directory — verify FMCSA licensing before you book.`,
    path: `/companies/${company.slug}`,
    noIndex: true,
  });
}

export default async function CompanyReviewProfilePage({ params }: Props) {
  const { slug } = await params;
  const company = await getMovingCompanyBySlug(slug);
  if (!company) notFound();
  permanentRedirect(`/companies/${company.slug}`);
}
