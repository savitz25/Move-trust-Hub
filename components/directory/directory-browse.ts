import type { DirectoryFilterInput } from '@/lib/directory/filter-companies';
import { normalizeCoverageFilter } from '@/lib/directory/coverage-filter';

/** One page of the default browse. `nextCursor` is a position in the full directory. */
export type DirectoryBrowsePage<T> = { companies: T[]; nextCursor: number | null };

/** No search and no filter. Sorting alone is still the default browse. */
export function isDefaultBrowse(filters: DirectoryFilterInput): boolean {
  return (
    !filters.search?.trim() &&
    !(filters.minRating && filters.minRating > 0) &&
    !(filters.maxPrice && filters.maxPrice < 12000) &&
    normalizeCoverageFilter(filters).mode === 'any' &&
    !filters.state &&
    !filters.counties?.length &&
    !filters.onlyFullService &&
    !filters.onlyVerified &&
    !filters.bbbMin &&
    !filters.services?.length &&
    !filters.recordedHqState &&
    !filters.recordedHqCity
  );
}

/**
 * Reads the directory in order from `cursor` and keeps the rows `keep` accepts, until
 * `limit` are found or the directory ends. Bounded, so one call cannot scan forever.
 */
export async function collectBrowsePage<T extends { slug: string }>(options: {
  cursor: number;
  limit: number;
  chunk: number;
  maxReads: number;
  read: (offset: number, limit: number) => Promise<{ companies: T[]; hasMore: boolean }>;
  keep: (company: T) => boolean;
}): Promise<DirectoryBrowsePage<T>> {
  const companies: T[] = [];
  const seen = new Set<string>();
  let cursor = options.cursor;
  for (let reads = 0; reads < options.maxReads; reads += 1) {
    const page = await options.read(cursor, options.chunk);
    for (const [index, company] of page.companies.entries()) {
      if (seen.has(company.slug) || !options.keep(company)) continue;
      seen.add(company.slug);
      companies.push(company);
      if (companies.length < options.limit) continue;
      const more = page.hasMore || index < page.companies.length - 1;
      return { companies, nextCursor: more ? cursor + index + 1 : null };
    }
    if (!page.hasMore) return { companies, nextCursor: null };
    cursor += options.chunk;
  }
  return { companies, nextCursor: cursor };
}
