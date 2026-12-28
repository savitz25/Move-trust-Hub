import type { Review } from '@/types';

/**
 * Legacy reviews rows and data/seed-reviews.ts stay in the repository.
 * They are not moderated community submissions, so public reads stay empty
 * when configuration is missing, the read fails, or the read succeeds.
 */
export function publicReviewsFromLegacyRead(
  _configured: boolean,
  _failed: boolean,
  _rows: Review[] | null
): Review[] {
  return [];
}
