import type { RefreshMode } from '@/lib/fmcsa/refresh/types';

/**
 * TH-DPR-001 R2 step A, set again for MOVE-DATA-WRITE-INTEGRITY-002.
 * Code pause so cron, GitHub Actions, and admin calls to `/api/refresh/fmcsa`
 * cannot insert another `fmcsa_refresh_runs` row while a fix is pending.
 * `refreshSingleCompanyFmcsa` and `runFmcsaRefresh` honor this pause.
 * Force does not bypass it. Not an environment variable — the default is paused with no env write.
 * A later change can set one mode to false here without touching the route.
 */
export const FMCSA_REFRESH_PAUSED = true;

export const FMCSA_REFRESH_PAUSE_REASON =
  'FMCSA refresh paused: MOVE-DATA-WRITE-INTEGRITY-002 writer fix pending';

const PAUSED_BY_MODE: Record<RefreshMode, boolean> = {
  full: true,
  incremental: true,
};

export function fmcsaRefreshPause(mode: RefreshMode): { paused: boolean; reason: string } {
  // Unknown modes stay paused. A later PR can set one known mode to false.
  const paused = PAUSED_BY_MODE[mode] ?? true;
  return {
    paused,
    reason: paused ? FMCSA_REFRESH_PAUSE_REASON : '',
  };
}
