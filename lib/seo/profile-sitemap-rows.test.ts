import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readProfileSitemapRows, type ProfileSitemapPage } from './profile-sitemap-rows';

const rows = (n: number, start = 0) => Array.from({ length: n }, (_, i) => ({ id: `c${start + i}` }));

function pages(answers: ProfileSitemapPage[]) {
  const calls: [number, number][] = [];
  const read = async (from: number, to: number) => {
    calls.push([from, to]);
    return answers.shift() ?? { data: [], error: null };
  };
  return { read, calls };
}

describe('profile sitemap rows', () => {
  it('reads every page until a short page', async () => {
    const { read, calls } = pages([
      { data: rows(3), error: null },
      { data: rows(3, 3), error: null },
      { data: rows(1, 6), error: null },
    ]);
    const out = await readProfileSitemapRows(read, 3);
    assert.equal(out.length, 7);
    assert.deepEqual(calls, [[0, 2], [3, 5], [6, 8]]);
  });

  it('throws when the first page fails, so no partial sitemap is served', async () => {
    const { read } = pages([{ data: null, error: { message: 'canceling statement due to statement timeout' } }]);
    await assert.rejects(readProfileSitemapRows(read, 3), /statement timeout/);
  });

  it('throws when a later page fails, discarding the pages already read', async () => {
    const { read } = pages([
      { data: rows(3), error: null },
      { data: null, error: { message: 'fetch failed' } },
    ]);
    await assert.rejects(readProfileSitemapRows(read, 3), /fetch failed/);
  });

  it('throws on an empty catalog', async () => {
    const { read } = pages([{ data: [], error: null }]);
    await assert.rejects(readProfileSitemapRows(read, 3), /no companies/);
  });

  it('throws rather than truncating past the row cap', async () => {
    const { read } = pages([
      { data: rows(3), error: null },
      { data: rows(3, 3), error: null },
      { data: rows(3, 6), error: null },
    ]);
    await assert.rejects(readProfileSitemapRows(read, 3, 6), /passed 6 rows/);
  });
});
