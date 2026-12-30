import 'server-only';
import type { Company } from '@/types';

/** Google snippet totals are not a public metric. Moderated company_reviews stay on their own query. */
export function countGoogleAttributedSnippets(_company: Company): number {
  return 0;
}

export function countAttributedReviewsForCompany(_company: Company): number {
  return 0;
}

export function countAttributedReviewsAcrossCompanies(companies: Company[]): number {
  return companies.reduce((sum, company) => sum + countAttributedReviewsForCompany(company), 0);
}

export async function getLiveAttributedReviewCount(): Promise<number> {
  return 0;
}
