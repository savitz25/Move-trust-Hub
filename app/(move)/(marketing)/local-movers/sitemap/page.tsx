import type { Metadata } from 'next';
import Link from 'next/link';
import { buildMovePageMetadata } from '@/lib/seo/move-metadata';

export const dynamic = 'force-static';

/** Not a directory. One robots tag, self canonical, kept out of the index. */
export const metadata: Metadata = buildMovePageMetadata({
  title: 'Local movers sitemap',
  description:
    'This address is not a local movers directory. Use the state guides or the XML sitemap.',
  path: '/local-movers/sitemap',
  noIndex: true,
});

export default function LocalMoversSitemapAliasPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">This is not a local movers directory</h1>
      <p className="mt-4 text-base leading-relaxed text-muted-foreground">
        County guides are listed by state. The XML list of those guides is separate from this
        address. This page is not a ranking and is not indexed.
      </p>
      <ul className="mt-6 space-y-2 text-sm">
        <li>
          <Link href="/local-movers" className="text-primary underline underline-offset-2">
            Local movers by state
          </Link>
        </li>
        <li>
          <Link href="/sitemap-local/sitemap.xml" className="text-primary underline underline-offset-2">
            Local movers XML sitemap
          </Link>
        </li>
      </ul>
    </main>
  );
}
