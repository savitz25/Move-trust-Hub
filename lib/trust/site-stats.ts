/**
 * Single source of truth for directory-wide trust metrics.
 * All homepage, hub, directory, and badge surfaces must import from here.
 */
import 'server-only';

import { getLiveAttributedReviewCount } from '@/lib/trust/attributed-review-count';
import { isPubliclyDisplayableCompany } from '@/lib/trust/company-display-policy';
import { getUnifiedDirectoryCompanies } from '@/lib/directory/unified-directory';
import { countAttributableReviews } from '@/lib/trust/verified-reviews';
import { getVerifiedDirectoryCompaniesSeed } from '@/lib/trust/verified-directory-seed';
import { seedDataEnabled } from '@/lib/companies/seed-data-mode';

export {
  METHODOLOGY_PAGE_PATH,
  METHODOLOGY_ANCHORS,
  methodologyHref,
  badgeLegendHref,
  type MethodologyReturnContext,
} from '@/lib/trust/methodology-paths';

const seedVerifiedDirectoryCompanies = getVerifiedDirectoryCompaniesSeed();

/**
 * Seed-only count — used by offline scripts and as a fallback.
 * Prefer {@link getSiteAttributableReviewCountLive} in UI.
 */
export function getSiteAttributableReviewCount(): number {
  return countAttributableReviews();
}

/** Live count from directory companies + Google snippets (auto-updates with ISR). */
export async function getSiteAttributableReviewCountLive(): Promise<number> {
  return getLiveAttributedReviewCount();
}

export function getVerifiedDirectoryCompanies() {
  return seedVerifiedDirectoryCompanies;
}

export type DirectoryTrustStats = {
  verifiedMovers: number;
  attributableReviews: number;
  fmcsaLicensed: number;
};

function buildStatsFromCompanies(
  companies: readonly unknown[],
  attributableReviews: number
): DirectoryTrustStats {
  const verifiedMovers = companies.length;

  return {
    verifiedMovers,
    attributableReviews,
    fmcsaLicensed: verifiedMovers,
  };
}

/** Seed-only metrics (scripts / offline). Prefer {@link getDirectoryTrustStatsAsync} in UI. */
export function getDirectoryTrustStats(): DirectoryTrustStats {
  return buildStatsFromCompanies(
    seedVerifiedDirectoryCompanies,
    getSiteAttributableReviewCount()
  );
}

/**
 * Live directory metrics for trust badges, methodology, homepage.
 * Revalidated with the companies directory cache (~5 min + tag on publish).
 */
export async function getDirectoryTrustStatsAsync(): Promise<DirectoryTrustStats | null> {
  try {
    const [companies, attributableReviews] = await Promise.all([
      getUnifiedDirectoryCompanies().then((rows) => rows.filter(isPubliclyDisplayableCompany)),
      getLiveAttributedReviewCount(),
    ]);
    if (companies.length > 0) {
      return buildStatsFromCompanies(companies, attributableReviews);
    }
  } catch {
    // fall through
  }
  // No live figures: show none. Seed figures (sample ratings) only with seed data enabled.
  return seedDataEnabled() ? getDirectoryTrustStats() : null;
}

export const ATTRIBUTED_REVIEWS_EXPLANATION =
  'Move Trust Hub does not publish Google review excerpts. A missing excerpt is not a count of customer experiences.';

/**
 * Site statistics do not show an attributed Google review count.
 * The argument remains so existing methodology and audit callers keep one call.
 */
export function formatAttributedReviewsLabel(count?: number): string {
  void (count ?? getSiteAttributableReviewCount());
  return 'Third-party review excerpts are not published on Move Trust Hub';
}
