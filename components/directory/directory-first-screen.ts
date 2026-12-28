import 'server-only';

import { unstable_cache } from 'next/cache';
import type { DirectoryBrowsePage } from '@/components/directory/directory-browse';
import { loadDirectoryBrowsePage } from '@/components/directory/load-directory-browse-page';
import { COMPANIES_DIRECTORY_TAG } from '@/lib/directory/revalidate-company';
import { logger } from '@/lib/logging/logger';
import type { Company } from '@/types';

/** One page of card fields. An empty page is a failed read here, so it is never stored. */
const readFirstScreenCached = unstable_cache(
  async () => {
    const page = await loadDirectoryBrowsePage({ cursor: 0 });
    if (!page.companies.length) throw new Error('directory first screen returned no companies');
    return page;
  },
  ['directory-first-screen-v5-listed-no-third-party'],
  { tags: [COMPANIES_DIRECTORY_TAG], revalidate: 300 }
);

/** The unfiltered first page of /companies in its default order. */
export async function loadDirectoryFirstScreen(): Promise<DirectoryBrowsePage<Company>> {
  try {
    return await readFirstScreenCached();
  } catch (err) {
    logger.warn('directory.first_screen.cache_read_failed', {
      message: err instanceof Error ? err.message : String(err),
    });
    return loadDirectoryBrowsePage({ cursor: 0 });
  }
}
