import type { Review } from '@/types';
import {
  getAttributableReviewsForCompany,
  isAttributableReview,
} from '@/lib/trust/verified-reviews';

export const NATIVE_REVIEW_VERIFIED_LABEL = 'Submitted to Move Trust Hub';

export const REVIEW_TRANSPARENCY_DISCLAIMER =
  'Move Trust Hub shows third-party ratings only as labeled external references with outbound links, and hosts moderated community submissions separately. Industry-reported volumes are never mixed into schema.org AggregateRating or Review markup.';

export const EDITORIAL_REVIEW_VOLUME_NOTE =
  'Industry-reported volume from third-party platforms — not independently checked by Move Trust Hub.';

export const EXTERNAL_REVIEW_ATTRIBUTION_NOTE =
  'External rating references with named reviewers where available. We do not republish full third-party review body text (Google, Trustpilot, BBB, etc.).';

export type ReviewSourceDisplay = {
  label: string;
  shortLabel: string;
  isAttributable: boolean;
  isNative: boolean;
  disclaimer?: string;
};

const GOOGLE_SEARCH_URL = 'https://www.google.com/search?q=';

export function getCompanyAttributableReviewCount(companyId: string): number {
  return getAttributableReviewsForCompany(companyId, 100).length;
}

export function formatEditorialReviewVolume(count: number | null | undefined): string {
  if (count == null || !Number.isFinite(count)) return 'Rating not available';
  if (count <= 0) return 'No reviews yet';
  return `${count.toLocaleString()} industry-reported`;
}

export function formatAttributableReviewCount(count: number): string {
  if (count === 0) return 'No external review references on file yet';
  if (count === 1) return '1 external review reference (link out — text not republished)';
  return `${count} external review references (link out — text not republished)`;
}

export function getReviewSourceDisplay(review: Review): ReviewSourceDisplay {
  if (isAttributableReview(review)) {
    return {
      label: `Attributed ${review.source} Review — ${review.author}, ${review.rating}★`,
      shortLabel: `Attributed ${review.source}`,
      isAttributable: true,
      isNative: false,
    };
  }

  if (review.source === 'Verified Customer') {
    return {
      label: 'Editorial research sample',
      shortLabel: 'Editorial sample',
      isAttributable: false,
      isNative: false,
      disclaimer: 'Internal research note — not emitted as structured review schema.',
    };
  }

  return {
    label: `${review.source} reference (unverified on-site)`,
    shortLabel: review.source,
    isAttributable: false,
    isNative: false,
    disclaimer: 'Third-party reference — not attributed or independently checked by Move Trust Hub.',
  };
}

export function buildGoogleAttributionSearchUrl(companyName: string): string {
  return `${GOOGLE_SEARCH_URL}${encodeURIComponent(`${companyName} moving company reviews`)}`;
}

/**
 * MOVE-PROFILE-V3-001A: no unattributed blended star rating in this output
 * — it has no single source, date, or link, so it cannot honestly be
 * presented as an evidence snapshot (see the public-render removal in
 * CompanyProfileStats / CompanyProfileReviewSources). This is also read
 * directly into a public <meta name="description"> on
 * app/(move)/auto-transport/[slug]/page.tsx, so the same rule applies here.
 */
export function companyProfileReviewMeta(params: {
  companyId: string;
  editorialReviewCount: number | null;
  editorialRating: number;
}): { headline: string; detail: string } {
  const attributable = getCompanyAttributableReviewCount(params.companyId);
  if (attributable > 0) {
    return {
      headline: formatAttributableReviewCount(attributable),
      detail: formatEditorialReviewVolume(params.editorialReviewCount),
    };
  }
  return {
    headline: formatEditorialReviewVolume(params.editorialReviewCount),
    detail: 'Confirm ratings on Google Maps before booking.',
  };
}
