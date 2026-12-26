export type AnalyticsEnvironment = 'production' | 'preview' | 'development';

export function analyticsEnvironment(): AnalyticsEnvironment {
  const vercel = process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.VERCEL_ENV;
  if (vercel === 'production') return 'production';
  if (vercel === 'preview') return 'preview';
  return 'development';
}

/**
 * Production token. Only NEXT_PUBLIC_POSTHOG_KEY turns collection on.
 * NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is ignored so an old name cannot enable it.
 */
export function posthogProjectToken(): string {
  return (process.env.NEXT_PUBLIC_POSTHOG_KEY || '').trim();
}

export function posthogHost(): string {
  return (process.env.NEXT_PUBLIC_POSTHOG_HOST || '').trim();
}

/**
 * GPC and Do Not Track do not block PostHog unless this is exactly `honor`.
 * Unset, blank, and every other value keep today's behavior: those signals are ignored.
 * The Founder sets this at GO time. Do not trim.
 */
export function posthogHonorsPrivacySignals(): boolean {
  return process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS === 'honor';
}

export type BrowserPrivacySignals = { gpc: boolean; dnt: string | null };

export function readBrowserPrivacySignals(): BrowserPrivacySignals {
  if (typeof navigator === 'undefined') return { gpc: false, dnt: null };
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean; doNotTrack?: string | null };
  const dnt = nav.doNotTrack;
  return {
    gpc: nav.globalPrivacyControl === true,
    dnt: dnt == null ? null : String(dnt),
  };
}

export function privacySignalBlocksPosthog(signal: BrowserPrivacySignals = readBrowserPrivacySignals()): boolean {
  if (!posthogHonorsPrivacySignals()) return false;
  return signal.gpc || signal.dnt === '1' || signal.dnt === 'yes';
}

/** Admin screens are never collected, including after a client-side navigation. */
export function isPosthogAdminPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const path = pathname.split('?')[0]?.split('#')[0] || '/';
  return path === '/admin' || path.startsWith('/admin/');
}

export function shouldEnablePosthog(): boolean {
  if (analyticsEnvironment() !== 'production') return false;
  if (!posthogProjectToken() || !posthogHost()) return false;
  if (privacySignalBlocksPosthog()) return false;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) return false;
    if (typeof navigator !== 'undefined' && navigator.webdriver) return false;
  }
  return true;
}
