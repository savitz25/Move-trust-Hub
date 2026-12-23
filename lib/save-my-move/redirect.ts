import {
  ISOLATED_MOVE_BROWSER_AUTH_ORIGIN_ENV,
  MOVE_QA_PROJECT_REF,
  MOVE_QA_SUPABASE_URL,
  PROPOSED_MOVE_QA_LOOPBACK_ORIGIN,
  extractSupabaseProjectRef,
} from '@/lib/supabase/canonical-project';
import {
  deploymentEnv,
  isIsolatedMoveBrowserAuthAdmitted,
} from '@/lib/supabase/config';

/** Default landing page after Save My Move sign-in. */
export const DEFAULT_POST_LOGIN_PATH = '/my-move';

/** Production site origin — never use localhost or Vercel preview URLs for auth. */
export const PRODUCTION_SITE_ORIGIN = 'https://www.movetrusthub.com';
const PRODUCTION_AUTH_HOSTS = new Set(['www.movetrusthub.com', 'movetrusthub.com']);

/**
 * Canonical OAuth / magic-link callback — must match Supabase Auth redirect allowlist.
 * Do not use window.location.origin; preview/staging hosts are not registered with Google.
 */
export const AUTH_CALLBACK_URL = `${PRODUCTION_SITE_ORIGIN}/auth/callback`;

const LOCAL_HOST_PATTERN = /localhost|127\.0\.0\.1/i;

/** True when a URL points at local development (must not be used for OAuth redirects). */
export function isLocalAuthUrl(url: string): boolean {
  try {
    return LOCAL_HOST_PATTERN.test(new URL(url).host);
  } catch {
    return LOCAL_HOST_PATTERN.test(url);
  }
}

/**
 * Post-auth browser redirect — production always uses movetrusthub.com,
 * never request origin (avoids Supabase Site URL localhost fallback leaking through).
 */
/**
 * Preview origin for isolated browser auth. Null unless admission is on and
 * the origin is an https host that is not Move production.
 */
export function approvedIsolatedAuthOrigin(): string | null {
  if (!isIsolatedMoveBrowserAuthAdmitted()) return null;
  // Literal property access so Next inlines this NEXT_PUBLIC value into the browser bundle.
  const raw = process.env.NEXT_PUBLIC_MOVE_ISOLATED_AUTH_ORIGIN?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return null;
    if (url.username || url.password || url.search || url.hash) return null;
    if (url.pathname !== '/' && url.pathname !== '') return null;
    const host = url.hostname.toLowerCase();
    if (PRODUCTION_AUTH_HOSTS.has(host) || host.endsWith('.supabase.co')) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function isolatedAuthOriginOrThrow(): string {
  const origin = approvedIsolatedAuthOrigin();
  if (!origin) {
    throw new Error(
      `${ISOLATED_MOVE_BROWSER_AUTH_ORIGIN_ENV} must be the https origin of this Move preview. Production auth origins are not used.`
    );
  }
  return origin;
}

function publicSupabaseRef(): string | null {
  return extractSupabaseProjectRef(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim());
}

function moveQaApprovalRequested(): boolean {
  return process.env.NEXT_PUBLIC_MOVE_QA_AUTH_APPROVED === '1';
}

/** Explicit MOVE_QA runtime. Vercel production and any other project never qualify. */
export function isIsolatedMoveQaAuthAdmitted(): boolean {
  if (deploymentEnv() === 'production') return false;
  if (!moveQaApprovalRequested()) return false;
  return process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() === MOVE_QA_SUPABASE_URL;
}

/** Loopback origin for admitted MOVE_QA. Request Host and forwarded headers are ignored. */
export function approvedMoveQaAuthOrigin(): string | null {
  if (!isIsolatedMoveQaAuthAdmitted()) return null;
  const raw = process.env.NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.origin !== PROPOSED_MOVE_QA_LOOPBACK_ORIGIN) return null;
    if (url.protocol !== 'http:') return null;
    if (url.hostname !== '127.0.0.1') return null;
    if (url.port !== '3411') return null;
    if (url.username || url.password || url.search || url.hash) return null;
    if (url.pathname !== '/' && url.pathname !== '') return null;
    return url.origin;
  } catch {
    return null;
  }
}

function rejectMismatchedMoveQaBinding(): void {
  const ref = publicSupabaseRef();
  const vercelProduction = deploymentEnv() === 'production';
  if (vercelProduction && ref === MOVE_QA_PROJECT_REF) {
    throw new Error(
      'MOVE_QA callback settings are rejected when VERCEL_ENV is production.'
    );
  }
  if (!vercelProduction && moveQaApprovalRequested() && ref !== MOVE_QA_PROJECT_REF) {
    throw new Error(
      'MOVE_QA callback approval does not match the configured project.'
    );
  }
}

function approvedMoveQaAuthOriginOrThrow(): string {
  const origin = approvedMoveQaAuthOrigin();
  if (!origin) {
    throw new Error(
      'MOVE_QA callback origin is missing or not the approved loopback origin. Production auth origins are not used.'
    );
  }
  return origin;
}

/**
 * Site origin for auth redirects. Production stays on www.movetrusthub.com.
 * MOVE_QA never falls back to that origin.
 */
export function moveAuthSiteOrigin(): string {
  rejectMismatchedMoveQaBinding();
  if (deploymentEnv() === 'production') {
    return PRODUCTION_SITE_ORIGIN;
  }
  if (isIsolatedMoveBrowserAuthAdmitted()) {
    return isolatedAuthOriginOrThrow();
  }
  if (publicSupabaseRef() === MOVE_QA_PROJECT_REF) {
    return approvedMoveQaAuthOriginOrThrow();
  }
  return PRODUCTION_SITE_ORIGIN;
}

export function productionAuthRedirect(path: string, request?: Request): string {
  const safePath = path.startsWith('/') ? path : `/${path}`;
  rejectMismatchedMoveQaBinding();
  if (isIsolatedMoveBrowserAuthAdmitted()) {
    return `${isolatedAuthOriginOrThrow()}${safePath}`;
  }
  if (publicSupabaseRef() === MOVE_QA_PROJECT_REF) {
    return `${approvedMoveQaAuthOriginOrThrow()}${safePath}`;
  }
  if (process.env.NODE_ENV === 'development') {
    const origin = request ? new URL(request.url).origin : 'http://localhost:3000';
    return `${origin}${safePath}`;
  }
  return `${PRODUCTION_SITE_ORIGIN}${safePath}`;
}

/** Callback for the current runtime. Production stays on www.movetrusthub.com. */
export function authCallbackUrl(): string {
  if (
    publicSupabaseRef() === MOVE_QA_PROJECT_REF ||
    (moveQaApprovalRequested() && deploymentEnv() !== 'production')
  ) {
    return `${moveAuthSiteOrigin()}/auth/callback`;
  }
  if (isIsolatedMoveBrowserAuthAdmitted()) {
    return `${isolatedAuthOriginOrThrow()}/auth/callback`;
  }
  return AUTH_CALLBACK_URL;
}

/** Auth callback URL with optional post-login `next` path (portal, my-move, etc.). */
export function authCallbackUrlWithNext(nextPath?: string | null): string {
  const next = sanitizePostLoginPath(nextPath);
  return `${authCallbackUrl()}?next=${encodeURIComponent(next)}`;
}

/**
 * Force redirect_to / emailRedirectTo to the production callback.
 * Supabase may substitute Site URL (e.g. localhost:3000) when allowlist is wrong.
 * Preserves `next` when present so portal OAuth still lands on /portal.
 */
const MOVE_QA_AUTH_PATHS = new Set([
  '/auth/callback',
  '/auth/confirm',
  '/auth/network-handoff',
]);

function isApprovedMoveQaRedirect(redirectTo: string, origin: string): boolean {
  try {
    const url = new URL(redirectTo);
    if (url.origin !== origin) return false;
    if (url.username || url.password) return false;
    return MOVE_QA_AUTH_PATHS.has(url.pathname);
  } catch {
    return false;
  }
}

export function ensureProductionOAuthUrl(oauthUrl: string): string {
  const qaBound =
    publicSupabaseRef() === MOVE_QA_PROJECT_REF ||
    (moveQaApprovalRequested() && deploymentEnv() !== 'production');
  if (qaBound) {
    rejectMismatchedMoveQaBinding();
    const origin = approvedMoveQaAuthOriginOrThrow();
    let parsed: URL;
    try {
      parsed = new URL(oauthUrl);
    } catch {
      throw new Error('MOVE_QA OAuth URL could not be validated.');
    }
    const redirectTo = parsed.searchParams.get('redirect_to');
    if (!redirectTo || !isApprovedMoveQaRedirect(redirectTo, origin)) {
      let nextFromRedirect: string | null = null;
      if (redirectTo) {
        try {
          nextFromRedirect = new URL(redirectTo).searchParams.get('next');
        } catch {
          nextFromRedirect = null;
        }
      }
      parsed.searchParams.set(
        'redirect_to',
        nextFromRedirect
          ? authCallbackUrlWithNext(nextFromRedirect)
          : authCallbackUrl()
      );
    }
    return parsed.toString();
  }

  try {
    const parsed = new URL(oauthUrl);
    const redirectTo = parsed.searchParams.get('redirect_to');
    const replaceRedirect =
      !redirectTo ||
      isLocalAuthUrl(redirectTo) ||
      (isIsolatedMoveBrowserAuthAdmitted() &&
        redirectTo.startsWith(PRODUCTION_SITE_ORIGIN));
    if (replaceRedirect) {
      let nextFromRedirect: string | null = null;
      if (redirectTo) {
        try {
          nextFromRedirect = new URL(redirectTo).searchParams.get('next');
        } catch {
          nextFromRedirect = null;
        }
      }
      parsed.searchParams.set(
        'redirect_to',
        nextFromRedirect
          ? authCallbackUrlWithNext(nextFromRedirect)
          : authCallbackUrl()
      );
    }
    return parsed.toString();
  } catch {
    return oauthUrl;
  }
}

const POST_LOGIN_REDIRECT_KEY = 'save-my-move-post-login-redirect';

/**
 * Restrict redirects to same-origin relative paths (open-redirect safe).
 * Preserves query string and hash, e.g. `/compare?slugs=a,b`.
 */
export function sanitizePostLoginPath(path?: string | null): string {
  if (!path) return DEFAULT_POST_LOGIN_PATH;
  const trimmed = path.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return DEFAULT_POST_LOGIN_PATH;
  }
  try {
    const url = new URL(trimmed, 'http://local');
    if (url.hostname !== 'local') return DEFAULT_POST_LOGIN_PATH;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return DEFAULT_POST_LOGIN_PATH;
  }
}

/** Current browser path including query string, safe for post-login redirect. */
export function getCurrentPathForRedirect(): string {
  if (typeof window === 'undefined') return DEFAULT_POST_LOGIN_PATH;
  return sanitizePostLoginPath(
    `${window.location.pathname}${window.location.search}${window.location.hash}`
  );
}

/** Persist intended redirect across OAuth / magic-link round trips (callback is primary). */
export function stashPostLoginRedirect(path: string): void {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(POST_LOGIN_REDIRECT_KEY, sanitizePostLoginPath(path));
}

export function consumeStashedPostLoginRedirect(): string | null {
  if (typeof window === 'undefined') return null;
  const stored = sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY);
  if (!stored) return null;
  sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
  return sanitizePostLoginPath(stored);
}