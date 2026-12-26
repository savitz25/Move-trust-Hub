'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { captureSanitizedPageview, syncPosthogIdentity } from '@/lib/analytics/posthog/capture';
import { getPosthogBrowser, peekPosthogBrowser } from '@/lib/analytics/posthog/posthog-browser';
import { isPosthogAdminPath, shouldEnablePosthog } from '@/lib/analytics/posthog/environment';

function PosthogPageviews() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastPath = useRef<string>('');

  useEffect(() => {
    if (!shouldEnablePosthog()) return;
    const path = pathname || '/';
    if (isPosthogAdminPath(path)) return;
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
  const pathname = usePathname();
  const excluded = isPosthogAdminPath(pathname);
  useEffect(() => {
    if (!shouldEnablePosthog() || excluded) return;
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
  }, [excluded]);
  return null;
}

function PosthogAdminGuard() {
  const pathname = usePathname();
  const excluded = isPosthogAdminPath(pathname);

  useEffect(() => {
    if (!shouldEnablePosthog()) return;
    if (excluded) {
      peekPosthogBrowser()?.stopSessionRecording();
      return;
    }
    let cancelled = false;
    void getPosthogBrowser()
      .then((client) => {
        if (cancelled || !client) return;
        if (isPosthogAdminPath(window.location.pathname)) {
          client.stopSessionRecording();
          return;
        }
        client.startSessionRecording();
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [excluded]);

  return null;
}

export function PosthogRoot() {
  return (
    <>
      <PosthogAdminGuard />
      <PosthogPageviews />
      <PosthogIdentity />
    </>
  );
}
