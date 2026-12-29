/** One page of company rows, as a Supabase range() read returns it. */
export type ProfileSitemapPage = {
  data: Record<string, unknown>[] | null;
  error: { message: string } | null;
};

export const PROFILE_SITEMAP_MAX_ROWS = 20_000;

/**
 * Every company row for the profile sitemap, page by page. All or nothing: a failed page,
 * an empty catalog, or a catalog past the row cap throws, so the sitemap request fails
 * (HTTP 500) instead of returning a successful sitemap with the profiles missing.
 * Search engines keep the last good copy after a failed fetch and try again later.
 */
export async function readProfileSitemapRows(
  readPage: (from: number, to: number) => PromiseLike<ProfileSitemapPage>,
  pageSize: number,
  maxRows = PROFILE_SITEMAP_MAX_ROWS
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += pageSize) {
    if (from >= maxRows) throw new Error(`profile sitemap read passed ${maxRows} rows`);
    const page = await readPage(from, from + pageSize - 1);
    if (page.error) throw new Error(`profile sitemap read failed: ${page.error.message}`);
    const data = page.data ?? [];
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  if (!rows.length) throw new Error('profile sitemap read returned no companies');
  return rows;
}
