'use server';

import {
  collectBrowsePage,
  isDefaultBrowse,
  type DirectoryBrowsePage,
} from '@/components/directory/directory-browse';
import { isFirstScreenMover } from '@/components/seo/mover-link-rules';
import { directoryFiltersFromSearchParams } from '@/lib/directory/build-directory-api-query';
import { DIRECTORY_PAGE_SIZE } from '@/lib/directory/page-size';
import { queryDirectoryPage } from '@/lib/directory/query-directory-page';
import type { Company } from '@/types';

/**
 * Default /companies browse: movers the Move Plan shortlist lists, with a USDOT number
 * on file. Read-only and public. Searches and filters use /api/directory/companies.
 */
export async function loadDirectoryBrowsePage(input: {
  cursor: number;
  sort?: string;
  engine?: string;
}): Promise<DirectoryBrowsePage<Company>> {
  const cursor = Number.isInteger(input?.cursor) ? Math.min(Math.max(input.cursor, 0), 20_000) : 0;
  const filters = directoryFiltersFromSearchParams({
    sort: typeof input?.sort === 'string' ? input.sort : undefined,
  });
  if (!isDefaultBrowse(filters)) return { companies: [], nextCursor: null };
  const engine = typeof input?.engine === 'string' ? input.engine : undefined;
  return collectBrowsePage({
    cursor,
    limit: DIRECTORY_PAGE_SIZE,
    chunk: DIRECTORY_PAGE_SIZE * 2,
    maxReads: 6,
    read: (offset, limit) => queryDirectoryPage({ offset, limit, filters, engine }),
    keep: isFirstScreenMover,
  });
}
