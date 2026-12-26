'use client';

import { analyticsEnvironment, isPosthogAdminPath, shouldEnablePosthog } from './environment';
import { getPosthogBrowser, peekPosthogBrowser } from './posthog-browser';
import { analyticsDistinctId, sanitizeAnalyticsUrl, stripForbiddenProperties } from './privacy';
import { TRUSTHUB_HUB, type TrustHubEventName, type TrustHubEventProperties } from './events';

export function commonTrustHubProperties(
  extra?: Partial<TrustHubEventProperties>,
): Record<string, string | number | boolean> {
  return stripForbiddenProperties({
    hub: TRUSTHUB_HUB,
    environment: analyticsEnvironment(),
    ...extra,
  });
}

export type TrustHubCaptureOptions = {
  sendBeforeUnload?: boolean;
};

let lastPageviewPath = '';

export function captureTrustEvent(
  event: TrustHubEventName | string,
  properties?: Partial<TrustHubEventProperties>,
  options?: TrustHubCaptureOptions,
): void {
  try {
    if (!shouldEnablePosthog()) return;
    if (typeof window !== 'undefined' && isPosthogAdminPath(window.location.pathname)) return;
    const payload = commonTrustHubProperties(properties);
    void getPosthogBrowser()
      .then((posthog) => {
        if (!posthog) return;
        if (options?.sendBeforeUnload) {
          posthog.capture(event, payload, { send_instantly: true, transport: 'sendBeacon' });
          return;
        }
        posthog.capture(event, payload);
      })
      .catch(() => undefined);
  } catch {
    // Observability must never break product flows.
  }
}

export function captureSanitizedPageview(pathname: string, href?: string): void {
  try {
    const path = pathname.split('?')[0] || '/';
    if (isPosthogAdminPath(path)) return;
    if (lastPageviewPath === path) return;
    lastPageviewPath = path;
    captureTrustEvent('$pageview', {
      surface: 'app_router',
      $pathname: path,
      $current_url: sanitizeAnalyticsUrl(href || pathname),
    } as Partial<TrustHubEventProperties>);
  } catch {
    // ignore
  }
}

export type PosthogIdentityClient = {
  identify: (distinctId: string, properties?: Record<string, string>) => void;
  reset: () => void;
  _isIdentified?: () => boolean;
};

/**
 * Signed-in: identify the opaque account id and the hub only.
 * Signed-out: reset only when PostHog still has an identified person, so a
 * guest session is not rotated on every page load.
 */
export function syncPosthogIdentity(
  client: PosthogIdentityClient | null,
  distinctId: string | null | undefined,
): 'identified' | 'reset' | 'skipped' {
  if (!client) return 'skipped';
  const accountId = analyticsDistinctId(distinctId);
  if (accountId) {
    client.identify(accountId, { hub: TRUSTHUB_HUB });
    return 'identified';
  }
  if (client._isIdentified?.()) {
    client.reset();
    return 'reset';
  }
  return 'skipped';
}

export function identifyTrustHubUser(distinctId: string | null | undefined): void {
  try {
    if (!analyticsDistinctId(distinctId)) return;
    if (!shouldEnablePosthog()) return;
    if (typeof window !== 'undefined' && isPosthogAdminPath(window.location.pathname)) return;
    void getPosthogBrowser()
      .then((posthog) => {
        syncPosthogIdentity(posthog, distinctId);
      })
      .catch(() => undefined);
  } catch {
    // ignore
  }
}

export function resetTrustHubUser(): void {
  try {
    if (typeof window !== 'undefined' && isPosthogAdminPath(window.location.pathname)) {
      peekPosthogBrowser()?.reset();
      return;
    }
    void getPosthogBrowser()
      .then((posthog) => {
        posthog?.reset();
      })
      .catch(() => undefined);
  } catch {
    // ignore
  }
}
