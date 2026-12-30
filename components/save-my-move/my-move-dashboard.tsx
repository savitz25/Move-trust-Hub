'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { GitCompare, Heart, LogOut, Package, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useSaveMyMove } from '@/components/save-my-move/save-my-move-provider';
import { ONE_ACCOUNT_ENABLED, useMyTrustHubHref } from '@/components/my-trusthub/my-trusthub-origin';
import { MoveHqHero } from '@/components/save-my-move/move-hq/move-hq-hero';
import { MoveHqQuickActions } from '@/components/save-my-move/move-hq/move-hq-quick-actions';
import { MyMoveReports } from '@/components/my-move-plan/my-move-reports';
import { MoveHqEmptyState } from '@/components/save-my-move/move-hq/move-hq-empty-state';
import { InventoryCard } from '@/components/save-my-move/move-hq/inventory-card';
import { MoverCard } from '@/components/save-my-move/move-hq/mover-card';
import { ComparisonCard } from '@/components/save-my-move/move-hq/comparison-card';
import { CompareBar } from '@/components/save-my-move/move-hq/compare-bar';
import { SettingsDrawer } from '@/components/save-my-move/move-hq/settings-drawer';
import {
  deleteInventoryAction,
  deleteComparisonAction,
  getMyMoveDashboardData,
  removeSavedMoverAction,
  saveInventoryAction,
  updateMoverNotesAction,
} from '@/actions/save-my-move';
import {
  exportAccountDataAction,
  deleteAccountAction,
} from '@/actions/account';
import { createBrowserSupabaseClient } from '@/lib/supabase/client';
import { clearQuoteCheckOnAccountExit, handleMoveAuthIdentity } from '@/lib/my-move-plan/account-tab';
import { MOVE_VIEWER_EVENT } from '@/lib/my-move-plan/storage';
import { DASHBOARD_DEMO_USER_ID, dashboardDataChoice } from '@/lib/save-my-move/dashboard-viewer';
import type { InventoryItem } from '@/store/calculator-store';
import { parseInventoryJson } from '@/lib/save-my-move/types';
import { generateInventoryPdf } from '@/lib/moving-calculator/pdf-export';
import { groupInventoryByRoom } from '@/lib/moving-calculator/group-inventory';
import { MOVE_PRESETS } from '@/lib/moving-calculator/move-presets';
import {
  computeMoveReadiness,
  greetingNameFromEmail,
  totalInventoryVolume,
} from '@/lib/save-my-move/dashboard-utils';
import { buildMyMoveDemoData } from '@/lib/save-my-move/dashboard-demo';
import type { MyMoveDashboardPayload } from '@/lib/save-my-move/dashboard-types';
import {
  listLocalSavedMovers,
  removeLocalSavedMover,
  updateLocalSavedMoverNotes,
  type LocalSavedMover,
} from '@/lib/save-my-move/local-shortlist';
import { liveNameView, recordLiveNames, type LiveNameCache } from '@/lib/save-my-move/live-name-cache';
import { clearAccountPartition } from '@/lib/save-my-move/device-partition';
import { useCompareStore } from '@/store/compare-store';
import { trackPdfDownloaded } from '@/components/ga-events';
import { toast } from 'sonner';

const EMPTY_NAMES: Record<string, string> = {};
const HIDDEN_SAVED =
  'Saved companies stay hidden until a live public listing confirms them.';

function useLivePublicNames(slugs: string[]) {
  const key = slugs.join('\n');
  // Answers persist across list changes: removing one saved mover must not send the remaining
  // rows back to "checking" (or hide them) while the shortlist refetches every name.
  const [cache, setCache] = useState<LiveNameCache>({});
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const view = useMemo(() => liveNameView(key ? key.split('\n') : [], cache), [key, cache]);
  const missingKey = view.missing.join('\n');
  useEffect(() => {
    const needed = missingKey ? missingKey.split('\n') : [];
    if (needed.length === 0) return;
    let cancelled = false;
    const run = async () => {
      const found: Record<string, string> = {};
      for (let index = 0; index < needed.length; index += 8) {
        const chunk = needed.slice(index, index + 8);
        const response = await fetch(
          `/api/compare/companies?slugs=${chunk.map((slug) => encodeURIComponent(slug)).join(',')}`,
        );
        if (!response.ok) throw new Error('live listing failed');
        const body = (await response.json()) as {
          companies?: Array<{ slug?: string; name?: string }>;
        };
        for (const company of body.companies ?? []) {
          if (company.slug && company.name) found[company.slug] = company.name;
        }
      }
      return found;
    };
    run().then(
      (found) => {
        if (cancelled) return;
        setFailedKey(null);
        setCache((prev) => recordLiveNames(prev, needed, found));
      },
      () => {
        if (!cancelled) setFailedKey(missingKey);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [missingKey]);
  const status: 'pending' | 'ready' | 'failed' =
    view.missing.length === 0 ? 'ready' : failedKey === missingKey ? 'failed' : 'pending';
  return { names: view.names, status } as const;
}

type Props = {
  initialData: MyMoveDashboardPayload | null;
  demo?: boolean;
  passwordEnabled?: boolean;
};

function emptyHqPayload(
  user: { id: string; email?: string | null },
  warning?: string
): MyMoveDashboardPayload {
  return {
    user: { id: user.id, email: user.email ?? '' },
    profile: null,
    inventories: [],
    movers: [],
    comparisons: [],
    companyNames: {},
    companySummaries: {},
    cloudSyncWarning: warning,
  };
}

export function MyMoveDashboard({
  initialData,
  demo = false,
  passwordEnabled = false,
}: Props) {
  const { user, loading, openSaveModal, markMoverUnsaved } = useSaveMyMove();
  const myTrustHubHref = useMyTrustHubHref('/my');
  const [data, setData] = useState(initialData);
  const [dataLoading, setDataLoading] = useState(false);
  const [cloudWarning, setCloudWarning] = useState<string | null>(
    initialData?.cloudSyncWarning ?? null
  );
  const [retryToken, setRetryToken] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [emailingId, setEmailingId] = useState<string | null>(null);
  const [selectedMovers, setSelectedMovers] = useState<string[]>([]);
  const [planCount, setPlanCount] = useState(0);
  const [localMoversTick, setLocalMoversTick] = useState(0);
  const compareSlugs = useCompareStore((s) => s.selectedSlugs);
  const compareHydrated = useCompareStore((s) => s.hasHydrated);
  const plansPrimary = planCount > 0;

  // Hydrate after mount so SSR and the first client render agree. Refresh when
  // returning to this workspace or when another tab changes device persistence.
  const [localMovers, setLocalMovers] = useState<LocalSavedMover[]>([]);
  const previousUserId = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const refresh = () => setLocalMovers(listLocalSavedMovers());
    refresh();
    window.addEventListener('storage', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener(MOVE_VIEWER_EVENT, refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener(MOVE_VIEWER_EVENT, refresh);
    };
  }, [localMoversTick, user?.id]);

  useEffect(() => {
    const next = user?.id ?? null;
    const choice = dashboardDataChoice({
      dataUserId: data?.user.id ?? null,
      userId: next,
      demo,
      retryToken,
      initialDataUserId: initialData?.user.id ?? null,
      previousUserId: previousUserId.current,
    });
    if (choice.clearSelection) {
      setSelectedMovers([]);
      setCloudWarning(null);
    }
    previousUserId.current = next;
  }, [user?.id, data, demo, retryToken, initialData]);

  const handleSignOut = async () => {
    // Always leave a clean page — never leave the user on a crashed client tree.
    clearQuoteCheckOnAccountExit();
    handleMoveAuthIdentity(null);
    try {
      setSettingsOpen(false);
      const supabase = createBrowserSupabaseClient();
      if (supabase) {
        await supabase.auth.signOut({ scope: 'global' });
      }
    } catch {
      // Session may already be gone; still navigate away.
    }
    try {
      for (const key of Object.keys(window.localStorage)) {
        if (key.startsWith('sb-') && key.includes('auth')) {
          window.localStorage.removeItem(key);
        }
      }
    } catch {
      // private mode / blocked storage
    }
    window.location.assign('/');
  };

  const retryCloudLoad = () => {
    setCloudWarning(null);
    setData(null);
    setRetryToken((n) => n + 1);
  };

  useEffect(() => {
    if (demo && user) {
      if (data?.user.id !== DASHBOARD_DEMO_USER_ID) {
        setData(buildMyMoveDemoData(user.email ?? 'you@example.com'));
        setCloudWarning(null);
      }
      return;
    }
    if (!user) return;
    // Skip only when the payload held now belongs to this user. SSR data for A
    // must not block a load after B, or after B returns to A.
    const choice = dashboardDataChoice({
      dataUserId: data?.user.id ?? null,
      userId: user.id,
      demo,
      retryToken,
      initialDataUserId: initialData?.user.id ?? null,
      previousUserId: previousUserId.current,
    });
    if (choice.skipFetch) return;

    let cancelled = false;

    async function loadDashboard() {
      setDataLoading(true);
      setCloudWarning(null);

      // Post-SSO: wait for session; one soft retry on transient null/401
      for (let attempt = 0; attempt < 2 && !cancelled; attempt++) {
        try {
          const next = await getMyMoveDashboardData();
          if (cancelled) return;
          if (next && next.user.id !== user!.id) {
            // The server session is a different account than this tab. Do not keep
            // or show that payload. Hold this tab's own empty shell with a warning,
            // so the load stops and Retry stays available.
            const mismatch = emptyHqPayload(
              user!,
              'Cloud plans unavailable. Tools on this device still work.'
            );
            setData(mismatch);
            setCloudWarning(mismatch.cloudSyncWarning ?? null);
            setDataLoading(false);
            return;
          }
          if (next) {
            setData(next);
            setCloudWarning(next.cloudSyncWarning ?? null);
            setDataLoading(false);
            return;
          }
          // null = not authenticated on server yet (or transient 401)
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 450));
            continue;
          }
        } catch (err) {
          console.error('[MyMoveDashboard] getMyMoveDashboardData', err);
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 450));
            continue;
          }
        }
      }

      if (cancelled) return;
      // Soft empty HQ — never hard Retry wall for empty / soft cloud failure
      const soft = emptyHqPayload(
        user!,
        'Cloud plans unavailable. Tools on this device still work.'
      );
      setData(soft);
      setCloudWarning(soft.cloudSyncWarning ?? null);
      setDataLoading(false);
    }

    void loadDashboard();
    return () => {
      cancelled = true;
    };
  }, [user, demo, retryToken, initialData]);

  const viewerChoice = dashboardDataChoice({
    dataUserId: data?.user.id ?? null,
    userId: user?.id ?? null,
    demo,
    retryToken,
    initialDataUserId: initialData?.user.id ?? null,
    previousUserId: previousUserId.current,
  });
  // Signed-in shell: show the held payload only when it belongs to this user.
  // Demo data uses demo-user and is exempt. Never wipe the held payload on sign-out.
  const viewData =
    viewerChoice.showUserId && data
      ? data
      : user
        ? emptyHqPayload(user)
        : null;

  const accountListKnown = Boolean(user) && !demo && viewerChoice.showUserId === user?.id && !cloudWarning && !data?.cloudSyncWarning && !dataLoading;
  const serverNames = viewData?.companyNames ?? EMPTY_NAMES;
  const liveLookupSlugs = useMemo(() => {
    const slugs = [...localMovers.map((mover) => mover.companySlug), ...compareSlugs];
    return [
      ...new Set(slugs.map((slug) => slug.trim()).filter((slug) => slug && !serverNames[slug])),
    ].sort();
  }, [localMovers, compareSlugs, serverNames]);
  const liveNames = useLivePublicNames(liveLookupSlugs);
  const confirmedDeviceName = (slug: string) => {
    if (serverNames[slug]) return serverNames[slug];
    if (liveNames.status !== 'ready') return null;
    return liveNames.names[slug] ?? null;
  };
  const displayMovers = useMemo(() => {
    const cloud = (viewData?.movers ?? []).map((m) => ({
      ...m,
      _local: false as const,
      sourceLabel: 'Account' as const,
    }));
    const localRows = localMovers.map((m) => ({
      id: `local:${m.origin ?? 'guest'}:${m.companySlug}`,
      company_slug: m.companySlug,
      notes: m.notes ?? null,
      created_at: m.savedAt,
      updated_at: m.savedAt,
      _local: true as const,
      sourceLabel: 'This device' as const,
      origin: m.origin,
    }));
    return { account: cloud, deviceOnly: localRows };
  }, [viewData?.movers, localMovers]);

  const readiness = useMemo(() => {
    if (!viewData) {
      return computeMoveReadiness({
        inventoryCount: 0,
        moverCount: localMovers.length,
        comparisonCount: 0,
      });
    }
    const moverCount = Math.max(
      viewData.movers.length,
      new Set([
        ...viewData.movers.map((m) => m.company_slug),
        ...localMovers.map((m) => m.companySlug),
      ]).size
    );
    return computeMoveReadiness({
      inventoryCount: viewData.inventories.length,
      moverCount,
      comparisonCount: viewData.comparisons.length + (compareSlugs.length >= 2 ? 1 : 0),
    });
  }, [viewData, localMovers, compareSlugs.length]);

  // Ensure compare store hydration flag for HQ tray
  useEffect(() => {
    if (useCompareStore.persist.hasHydrated()) {
      useCompareStore.getState().setHasHydrated(true);
    }
    return useCompareStore.persist.onFinishHydration(() => {
      useCompareStore.getState().setHasHydrated(true);
    });
  }, []);

  // Brief session resolve only (no account yet to show)
  if (loading && !user) {
    return (
      <div className="h-48 rounded-2xl border bg-muted/20 animate-pulse" aria-busy="true">
        <span className="sr-only">Checking sign-in…</span>
      </div>
    );
  }

  // A device Save is independent of both a move plan and an account. Both
  // signed-out layouts must expose the same shortlist written by the profile.
  const guestShortlist = (
    <section aria-labelledby="guest-movers-heading" className="space-y-4">
      <h2 id="guest-movers-heading" className="text-lg font-semibold">Saved movers on this device</h2>
      <p className="text-sm text-muted-foreground">
        Have a written estimate?{' '}
        <Link href="/tools/move-quote-check" className="font-semibold text-primary hover:underline">
          Run Move Quote Check
        </Link>
        {' '}or{' '}
        <Link href="/tools/move-quote-check/compare" className="font-semibold text-primary hover:underline">
          compare two estimates
        </Link>
        . Research only — no ranking and no lead form.
      </p>
      {localMovers.length === 0 ? (
        <MoveHqEmptyState icon={Heart} title="No saved movers"
          description="Save a mover from its profile to keep it here without signing in."
          ctaLabel="Browse movers" ctaHref="/companies" />
      ) : (
        <ul className="space-y-3">
          {localMovers.map((mover) => {
            const companyName = confirmedDeviceName(mover.companySlug);
            return (
            <li key={`${mover.origin ?? 'guest'}:${mover.companySlug}`} className="flex items-center justify-between gap-4 rounded-xl border p-4">
              <span className="min-w-0">
                {companyName ? (
                  <Link href={`/companies/${mover.companySlug}`} className="font-medium hover:underline">
                    {companyName}
                  </Link>
                ) : (
                  <span className="text-sm text-muted-foreground">
                    {liveNames.status === 'pending' ? 'Checking live public listings…' : HIDDEN_SAVED}
                  </span>
                )}
                <span className="mt-1 block text-xs text-muted-foreground">This device</span>
              </span>
              <Button type="button" variant="outline" size="sm"
                aria-label={companyName ? `Remove ${companyName} from this device` : 'Remove a saved company that is not on a live public listing'}
                onClick={() => {
                  try {
                    removeLocalSavedMover(mover.companySlug);
                    markMoverUnsaved(mover.companySlug);
                    // Re-read storage now so the row leaves this render, not on the next event.
                    setLocalMovers(listLocalSavedMovers());
                    setLocalMoversTick((n) => n + 1);
                    toast.success('Removed from this device');
                  } catch {
                    toast.error('Could not remove this mover. Check browser storage and try again.');
                  }
                }}>Remove</Button>
            </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  // --- Signed out, one-account mode: My Move is the Move workspace; the account is My TrustHub ---
  if (!user && ONE_ACCOUNT_ENABLED) {
    return (
      <div className="space-y-6">
        <MyMoveReports compact onPlanCount={setPlanCount} />
        {guestShortlist}
        <div
          className="flex flex-col gap-3 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
          data-mth-one-account="true"
        >
          <div>
            <p className="text-sm font-medium text-foreground">Your account is My TrustHub</p>
            <p className="mt-1 text-sm text-muted-foreground">
              My Move keeps your plans, inventories, reports and comparisons on this device. Movers
              you keep in My TrustHub live in your one TrustHub account, ready on any device.
            </p>
          </div>
          <Button asChild className="gap-2 shrink-0">
            <a href={myTrustHubHref}>Open My TrustHub</a>
          </Button>
        </div>
        <div className="rounded-2xl border border-dashed bg-muted/20 p-6 text-center sm:p-8">
          <h2 className="text-lg font-semibold">Keep movers from any profile</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Save a mover on its profile. That one Save keeps it on this device. My Move
            remains the workspace for plans, inventories, reports, comparisons, and notes.
          </p>
          <Button asChild className="mt-4" variant="outline">
            <Link prefetch={false} href="/companies">Find movers</Link>
          </Button>
        </div>
      </div>
    );
  }

  // --- Signed out: guest HQ + Sign in ---
  if (!user) {
    return (
      <div className="space-y-6">
        <MyMoveReports compact onPlanCount={setPlanCount} />
        {guestShortlist}
        <div className="flex flex-col gap-3 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">Sign in (optional)</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Tools work without an account. Sign in to sync inventories and shortlists across
              devices — guest plans on this device stay either way.
            </p>
          </div>
          <Button
            className="gap-2 shrink-0"
            onClick={() => openSaveModal({ redirectPath: '/my-move', context: 'dashboard' })}
          >
            Sign in
          </Button>
        </div>
        <div className="rounded-2xl border border-dashed bg-muted/20 p-6 text-center sm:p-8">
          <h2 className="text-lg font-semibold">Sync across devices</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            One Ask Trust Hub account across Move, Insurance, and Lending. Magic link by default —
            or optional password. Also Google and Facebook.
          </p>
          <Button
            className="mt-4"
            variant="outline"
            onClick={() => openSaveModal({ redirectPath: '/my-move', context: 'dashboard' })}
          >
            Save My Move
          </Button>
        </div>
      </div>
    );
  }

  // --- Signed in: ALWAYS account chrome (even while cloud loads / soft-fails) ---
  const isDemoMode = demo;
  const copyAllowed = isDemoMode || viewerChoice.showUserId === user.id;
  const shell = viewData!;
  const greetingName = greetingNameFromEmail(user.email ?? shell.user.email);
  const volumeTotal = totalInventoryVolume(shell.inventories);
  const bannerText = cloudWarning || shell.cloudSyncWarning || null;

  const accountStrip = (
    <div className="flex flex-col gap-3 rounded-2xl border border-primary/15 bg-card px-4 py-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm text-muted-foreground">
          Signed in as{' '}
          <span className="ph-no-capture font-medium text-foreground break-all" data-ph-mask="">
            {user.email ?? shell.user.email ?? 'Account'}
          </span>
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Research workspace only — guest tools still work without an account. Sign out anytime;
          local plans on this device stay.
        </p>
        {bannerText ? (
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
            <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-2 py-1.5 flex-1">
              {bannerText}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={retryCloudLoad}
              disabled={dataLoading}
            >
              Retry
            </Button>
          </div>
        ) : null}
      </div>
      <Button
        variant="outline"
        size="sm"
        className="gap-2 shrink-0"
        onClick={() => void handleSignOut()}
      >
        <LogOut className="h-4 w-4" />
        Sign out
      </Button>
    </div>
  );

  const handleExport = async () => {
    setExporting(true);
    try {
      const exported = await exportAccountDataAction();
      const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `move-trust-hub-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Data downloaded');
    } catch {
      toast.error('Export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!confirm('Permanently delete your account and all saved data? This cannot be undone.')) return;
    setDeleting(true);
    try {
      await deleteAccountAction();
      try {
        if (user?.id) {
          clearAccountPartition(localStorage, user.id, ['mth-local-saved-movers', 'mth-my-move-plans-library-v1']);
        }
      } catch {
        // A non-uuid id is not a device partition. The account delete already finished.
      }
      toast.success('Account deleted');
      clearQuoteCheckOnAccountExit();
      handleMoveAuthIdentity(null);
      window.location.href = '/';
    } catch {
      toast.error('Could not delete account');
    } finally {
      setDeleting(false);
    }
  };

  const handleDownloadPdf = (
    inventory: InventoryItem[],
    totalVolume: number,
    totalItems: number,
    movePreset: string | null
  ) => {
    if (!copyAllowed) return;
    if (inventory.length === 0) {
      toast.error('Inventory is empty');
      return;
    }
    const presetLabel = movePreset
      ? MOVE_PRESETS.find((p) => p.id === movePreset)?.label ?? null
      : null;
    generateInventoryPdf({
      inventory,
      groupedByRoom: groupInventoryByRoom(inventory),
      totalVolume,
      totalItems,
      presetLabel,
    });
    trackPdfDownloaded({ volume: Math.round(totalVolume), item_count: totalItems });
    toast.success('PDF downloaded');
  };

  const handleEmailInventory = async (
    inventory: InventoryItem[],
    name: string,
    movePreset: string | null,
    inventoryId: string
  ) => {
    if (!copyAllowed) return;
    setEmailingId(inventoryId);
    try {
      const res = await fetch('/api/save-my-move/email-inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inventory, name, movePreset }),
      });
      const payload = (await res.json().catch(() => null)) as {
        error?: string;
        pdfAttached?: boolean;
      } | null;

      if (!res.ok) {
        toast.error(payload?.error ?? 'Could not send email');
        return;
      }

      toast.success('Inventory emailed', {
        description: payload?.pdfAttached
          ? 'Sent to your email with PDF attached.'
          : 'Sent to your email.',
      });
    } catch {
      toast.error('Could not send email. Check your connection and try again.');
    } finally {
      setEmailingId(null);
    }
  };

  const refreshAfter = async (fn: () => Promise<void>) => {
    if (isDemoMode) {
      toast.message('Demo mode — action not saved');
      return;
    }
    await fn();
    window.location.reload();
  };

  const handleRename = async (id: string, name: string, items: InventoryItem[]) => {
    if (isDemoMode) {
      toast.message('Demo mode — rename not saved');
      return;
    }
    if (!copyAllowed) return;
    const inv = shell.inventories.find((i) => i.id === id);
    if (!inv) return;
    try {
      await saveInventoryAction({
        id,
        name,
        inventory: items,
        mode: inv.mode ?? 'room',
        movePreset: inv.move_preset,
      });
    } catch {
      toast.error('The account did not rename this inventory.');
      return;
    }
    toast.success('Inventory renamed');
    window.location.reload();
  };

  const handleDuplicate = async (
    id: string,
    name: string,
    items: InventoryItem[],
    movePreset: string | null
  ) => {
    if (isDemoMode) {
      toast.message('Demo mode — duplicate not saved');
      return;
    }
    if (!copyAllowed) return;
    const inv = shell.inventories.find((i) => i.id === id);
    if (!inv) return;
    try {
      await saveInventoryAction({
        name: `${name} (copy)`,
        inventory: items,
        mode: inv.mode ?? 'room',
        movePreset,
      });
    } catch {
      toast.error('The account did not duplicate this inventory.');
      return;
    }
    toast.success('Inventory duplicated');
    window.location.reload();
  };

  const toggleMoverSelect = (slug: string) => {
    setSelectedMovers((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]
    );
  };

  return (
    <div className="space-y-6 pb-24 md:pb-8">
      {accountStrip}

      {dataLoading && !data ? (
        <p className="text-xs text-muted-foreground" aria-live="polite">
          Syncing cloud data…
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        {isDemoMode && (
          <span className="text-xs font-medium text-amber-700 bg-amber-500/10 border border-amber-500/20 rounded-full px-3 py-1">
            Preview mode — add <code className="font-mono">?demo=1</code> to explore the layout
          </span>
        )}
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => setSettingsOpen(true)}
          aria-label="Open settings"
        >
          <Settings className="h-4 w-4" />
          <span className="hidden sm:inline">Settings</span>
        </Button>
      </div>

      <MoveHqHero
        greetingName={greetingName}
        totalVolume={volumeTotal}
        inventoryCount={shell.inventories.length}
        readiness={readiness}
      />

      <MoveHqQuickActions />

      {/* Focal point: full move reports */}
      <MyMoveReports compact onPlanCount={setPlanCount} />

      {/* Secondary library — de-emphasized when plans exist */}
      <div
        className={cn(
          'grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8',
          plansPrimary && 'opacity-95'
        )}
      >
        <section
          className={cn(
            'lg:col-span-7 space-y-4',
            plansPrimary && shell.inventories.length === 0 && 'order-2'
          )}
          aria-labelledby="inventories-heading"
        >
          <div className="flex items-center justify-between gap-2">
            <h2
              id="inventories-heading"
              className={cn(
                'font-semibold flex items-center gap-2',
                plansPrimary ? 'text-base text-muted-foreground' : 'text-lg'
              )}
            >
              <Package className="h-5 w-5 text-primary" aria-hidden="true" />
              Saved inventories
            </h2>
            {plansPrimary ? (
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Secondary
              </span>
            ) : null}
          </div>
          {shell.inventories.length === 0 ? (
            <MoveHqEmptyState
              icon={Package}
              title="No inventories yet"
              description={
                plansPrimary
                  ? 'Optional — your full move plan already includes inventory. Use the calculator to save extra named lists.'
                  : "Build a room-by-room list in the calculator — we'll auto-name it and track your volume."
              }
              ctaLabel="Open calculator"
              ctaHref="/moving-calculator"
              quiet={plansPrimary}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {shell.inventories.map((inv) => {
                const items = parseInventoryJson(inv.inventory);
                return (
                  <InventoryCard
                    key={inv.id}
                    id={inv.id}
                    name={inv.name}
                    movePreset={inv.move_preset}
                    totalVolume={Number(inv.total_volume ?? 0)}
                    totalItems={inv.total_items ?? 0}
                    items={items}
                    emailing={emailingId === inv.id}
                    onRename={handleRename}
                    onDuplicate={handleDuplicate}
                    onDelete={(id) => refreshAfter(() => deleteInventoryAction(id))}
                    onDownloadPdf={handleDownloadPdf}
                    onEmail={handleEmailInventory}
                  />
                );
              })}
            </div>
          )}
        </section>

        <div className="lg:col-span-5 space-y-8">
          <section aria-labelledby="movers-heading" className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="movers-heading"
                className={cn(
                  'font-semibold flex items-center gap-2',
                  plansPrimary ? 'text-base text-muted-foreground' : 'text-lg'
                )}
              >
                <Heart className="h-5 w-5 text-primary" aria-hidden="true" />
                Saved movers
              </h2>
              {plansPrimary ? (
                <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Secondary
                </span>
              ) : null}
            </div>
            <p className="text-sm text-muted-foreground">
              Have a written estimate?{' '}
              <Link href="/tools/move-quote-check" className="font-semibold text-primary hover:underline">
                Run Move Quote Check
              </Link>
              {' '}or{' '}
              <Link href="/tools/move-quote-check/compare" className="font-semibold text-primary hover:underline">
                compare two estimates
              </Link>
              . Research only — no ranking and no lead form.
            </p>
            {displayMovers.account.length === 0 && displayMovers.deviceOnly.length === 0 ? (
              <MoveHqEmptyState
                icon={Heart}
                title="No saved movers"
                description={
                  plansPrimary
                    ? 'Optional — movers on your plans are already shortlisted. Save more from the directory anytime.'
                    : 'Shortlist movers from the directory. Compare records side by side. Order is not a rating.'
                }
                ctaLabel="Browse movers"
                ctaHref="/companies"
                quiet={plansPrimary}
              />
            ) : (
              <div className="space-y-3">
                {accountListKnown && displayMovers.account.length === 0 ? (
                  <p className="text-sm text-muted-foreground">None saved in this Move account.</p>
                ) : null}
                {[...displayMovers.account, ...displayMovers.deviceOnly].map((mover, index) => {
                  const companyName = mover._local
                    ? confirmedDeviceName(mover.company_slug)
                    : serverNames[mover.company_slug] ?? null;
                  return (
                  <div key={mover.id}>
                    {index === displayMovers.account.length && displayMovers.deviceOnly.length > 0 ? (
                      <h3 className="pb-3 pt-2 text-sm font-semibold text-muted-foreground">On this device only</h3>
                    ) : null}
                    {companyName ? (
                    <MoverCard
                      id={mover.id}
                      companySlug={mover.company_slug}
                      companyName={companyName}
                      summary={shell.companySummaries[mover.company_slug]}
                      notes={mover.notes}
                      sourceLabel={mover.sourceLabel}
                      selected={selectedMovers.includes(mover.company_slug)}
                      onToggleSelect={toggleMoverSelect}
                      onNotesChange={(id, notes) => {
                        if (isDemoMode) return Promise.resolve();
                        if (String(id).startsWith('local:')) {
                          const saved = updateLocalSavedMoverNotes(mover.company_slug, notes);
                          if (!saved) {
                            toast.error('Could not save notes on this device');
                            return Promise.resolve();
                          }
                          setLocalMoversTick((n) => n + 1);
                          toast.success('Notes saved on this device');
                          return Promise.resolve();
                        }
                        return updateMoverNotesAction(id, notes).then(
                          () => {
                            toast.success('Notes saved');
                          },
                          () => {
                            toast.error('The account did not save these notes.');
                          },
                        );
                      }}
                      onRemove={async (id) => {
                        if (String(id).startsWith('local:')) {
                          const origin = id.includes(':account:') ? 'account' : 'guest';
                          removeLocalSavedMover(mover.company_slug, origin);
                          setLocalMovers(listLocalSavedMovers());
                          setLocalMoversTick((n) => n + 1);
                          toast.success('Removed from this device');
                          return;
                        }
                        await refreshAfter(() => removeSavedMoverAction(id));
                      }}
                      demo={isDemoMode}
                    />
                    ) : (
                      <div className="flex items-center justify-between gap-4 rounded-xl border p-4">
                        <p className="text-sm text-muted-foreground">
                          {mover._local && liveNames.status === 'pending'
                            ? 'Checking live public listings…'
                            : HIDDEN_SAVED}
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label="Remove a saved company that is not on a live public listing"
                          onClick={() => {
                            if (String(mover.id).startsWith('local:')) {
                              const origin = mover.id.includes(':account:') ? 'account' : 'guest';
                              removeLocalSavedMover(mover.company_slug, origin);
                              setLocalMovers(listLocalSavedMovers());
                              setLocalMoversTick((n) => n + 1);
                              toast.success('Removed from this device');
                              return;
                            }
                            void refreshAfter(() => removeSavedMoverAction(mover.id));
                          }}
                        >
                          Remove
                        </Button>
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Active device compare tray (directory selections) */}
          {compareHydrated && compareSlugs.length > 0 ? (
            <section aria-labelledby="active-compare-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="active-compare-heading"
                  className="text-base font-semibold flex items-center gap-2"
                >
                  <GitCompare className="h-5 w-5 text-primary" aria-hidden="true" />
                  Active compare ({compareSlugs.length}/4)
                </h2>
                <Button asChild size="sm" variant="outline">
                  <Link
                    href={`/compare?${compareSlugs.map((s) => `add=${encodeURIComponent(s)}`).join('&')}`}
                  >
                    Open compare
                  </Link>
                </Button>
              </div>
              <ul className="rounded-xl border bg-card divide-y text-sm">
                {compareSlugs.map((slug) => {
                  const companyName = confirmedDeviceName(slug);
                  return (
                  <li key={slug} className="px-3 py-2 flex justify-between gap-2">
                    {companyName ? (
                      <Link href={`/companies/${slug}`} className="text-primary hover:underline truncate">
                        {companyName}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">
                        {liveNames.status === 'pending' ? 'Checking live public listings…' : HIDDEN_SAVED}
                      </span>
                    )}
                    <button
                      type="button"
                      className="text-xs text-muted-foreground hover:text-foreground shrink-0"
                      onClick={() => useCompareStore.getState().removeCompany(slug)}
                    >
                      Remove
                    </button>
                  </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="comparisons-heading" className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="comparisons-heading"
                className={cn(
                  'font-semibold flex items-center gap-2',
                  plansPrimary ? 'text-base text-muted-foreground' : 'text-lg'
                )}
              >
                <GitCompare className="h-5 w-5 text-primary" aria-hidden="true" />
                Saved comparisons
              </h2>
              {plansPrimary ? (
                <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Secondary
                </span>
              ) : null}
            </div>
            {shell.comparisons.length === 0 ? (
              <MoveHqEmptyState
                icon={GitCompare}
                title="No comparisons saved"
                description={
                  plansPrimary
                    ? 'Optional — compare movers from your plan shortlist anytime.'
                    : 'Pick two or more movers and save a side-by-side view for price and rating deltas.'
                }
                ctaLabel="Compare movers"
                ctaHref="/compare"
                quiet={plansPrimary}
              />
            ) : (
              <div className="space-y-3">
                {shell.comparisons.map((comp) => (
                  <ComparisonCard
                    key={comp.id}
                    id={comp.id}
                    name={comp.name}
                    slugs={comp.company_slugs ?? []}
                    companyNames={shell.companyNames}
                    companySummaries={shell.companySummaries}
                    onDelete={(id) => refreshAfter(() => deleteComparisonAction(id))}
                    demo={isDemoMode}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      <CompareBar
        selectedSlugs={selectedMovers}
        companyNames={shell.companyNames}
        onClear={() => setSelectedMovers([])}
      />

      <SettingsDrawer
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        email={user.email ?? shell.user.email}
        marketingOptIn={shell.profile?.marketing_opt_in ?? false}
        moverAlertsOptIn={shell.profile?.mover_alerts_opt_in ?? false}
        passwordEnabled={passwordEnabled}
        exporting={exporting}
        deleting={deleting}
        onExport={handleExport}
        onDeleteAccount={handleDeleteAccount}
        onSignOut={handleSignOut}
      />
    </div>
  );
}
