import type { PublicationState } from '@/lib/provider/types';

/**
 * API and Compare visibility. A missing publication_state is not visible.
 * Directory and state pages keep the legacy null-visible rule in
 * isConsumerVisibleCompany.
 */
const API_COMPARE_PUBLISHABLE_STATES: readonly PublicationState[] = [
  'PUBLISHABLE',
  'INDEXABLE',
  'VERIFIED',
];

export function isApiComparePublishable(company: {
  publicationState?: PublicationState | string | null;
}): boolean {
  const state = company.publicationState;
  if (!state) return false;
  return (API_COMPARE_PUBLISHABLE_STATES as readonly string[]).includes(state);
}
