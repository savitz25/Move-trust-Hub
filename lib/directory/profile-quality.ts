/**
 * Phase 4 — profile thinness / indexation policy.
 * Prefer fewer strong profiles over aggressive indexation of stubs.
 */

import type { Company } from '@/types';
import { profileIndexDecision } from '@/lib/seo/profile-index-policy';

export type ProfileQuality = {
  /** Enough substance for normal indexation */
  indexable: boolean;
  reason: string;
  /** Research page is still useful for users who land there */
  usable: boolean;
};

/** Same rule as the profile page and the sitemap. The page still loads either way. */
export function assessProfileQuality(company: Company): ProfileQuality {
  const decision = profileIndexDecision(company);
  return {
    indexable: decision.index,
    reason: decision.reason,
    usable: true,
  };
}
