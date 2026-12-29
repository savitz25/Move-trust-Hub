'use server';

import { filterCompanies } from '@/lib/directory/filter-companies';
import { stripPublicReputationScore } from '@/lib/directory/public-company-payload';
import type { DirectorySearchScope } from '@/lib/directory/search-scope';
import { getUnifiedDirectoryCompanies } from '@/lib/directory/unified-directory';
import { omitUnrecordedPublicComplaints } from '@/lib/provider/public-complaints';
import type { Company } from '@/types';

export type SearchMoversDirectoryResult = {
  success: boolean;
  results: Company[];
  totalMatches: number;
  query: string;
};

export async function searchMoversDirectory(input: {
  query: string;
  scope?: DirectorySearchScope;
  limit?: number;
}): Promise<SearchMoversDirectoryResult> {
  const query = input.query.trim();
  const limit = Math.min(Math.max(input.limit ?? 8, 1), 24);

  if (!query) {
    return { success: true, results: [], totalMatches: 0, query };
  }

  const all = await getUnifiedDirectoryCompanies();
  const matched = filterCompanies(all, {
    search: query,
    scope: input.scope,
    sort: 'name',
  });

  return {
    success: true,
    results: matched
      .slice(0, limit)
      .map((company) => omitUnrecordedPublicComplaints(stripPublicReputationScore(company))),
    totalMatches: matched.length,
    query,
  };
}