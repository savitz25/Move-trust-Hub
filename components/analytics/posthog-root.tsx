'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { captureSanitizedPageview, syncPosthogIdentity } from '@/lib/analytics/posthog/capture';
import { getPosthogBrowser } from '@/lib/analytics/posthog/posthog-browser';
import { shouldEnablePosthog } from '@/lib/analytics/posthog/environment';

function PosthogPageviews() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastPath = useRef<string>('');

  useEffect(() => {
    if (!shouldEnablePosthog()) return;
    const path = pathname || '/';
    void getPosthogBrowser()
      .then((posthog) => {
        if (!posthog) return;
        if (lastPath.current === path) return;
        lastPath.current = path;
        captureSanitizedPageview(path, window.location.href);
      })
      .catch(() => undefined);
  }, [pathname, searchParams]);

  return null;
}

function PosthogIdentity() {
  useEffect(() => {
    if (!shouldEnablePosthog()) return;
    let cancelled = false;
    const pull = () => {
      void fetch('/api/analytics/identity', { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : { distinctId: null }))
        .then((body: { distinctId?: string | null }) => {
          if (cancelled) return;
          return getPosthogBrowser().then((client) => {
            if (cancelled) return;
            syncPosthogIdentity(client, body.distinctId ?? null);
          });
        })
        .catch(() => undefined);
    };
    pull();
    window.addEventListener('focus', pull);
    window.addEventListener('pageshow', pull);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', pull);
      window.removeEventListener('pageshow', pull);
    };
  }, []);
  return null;
}

export function PosthogRoot() {
  useEffect(() => {
    void getPosthogBrowser().catch(() => undefined);
  }, []);
  return (
    <>
      <PosthogPageviews />
      <PosthogIdentity />
    </>
  );
}
