'use client';

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatDistanceToNow } from 'date-fns';
import {
  Archive,
  ArchiveRestore,
  FileText,
  LogOut,
  MapPin,
  MoreHorizontal,
  Package,
  Pencil,
  Send,
  Trash2,
  Truck,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { useSaveMyMove } from '@/components/save-my-move/save-my-move-provider';
import { createBrowserSupabaseClient } from '@/lib/supabase/client';
import { clearQuoteCheckOnAccountExit, handleMoveAuthIdentity } from '@/lib/my-move-plan/account-tab';
import { cloudListMatchesTab, uploadStopped } from '@/lib/my-move-plan/account-upload';
import { activeAccountPartition } from '@/lib/save-my-move/device-partition';
import {
  ACTIVE_PLAN_ID_KEY,
  PLAN_LIBRARY_KEY,
  archiveLocalPlan,
  buildPlanName,
  deleteLocalPlan,
  getActivePlanId,
  getLocalPlan,
  listLocalPlans,
  mergeCloudPlansIntoLocal,
  openPlanInSession,
  planStats,
  renameLocalPlan,
  snapshotSessionPlanToLibrary,
  upsertLocalWithCloudId,
  type MovePlanRecord,
} from '@/lib/my-move-plan/plan-library';
import {
  archiveDevicePlanAfterAccount,
  deleteDevicePlanAfterAccount,
  renameDevicePlanAfterAccount,
  saveDevicePlanAfterAccount,
} from '@/lib/my-move-plan/account-write-order';
import { localPlansToInsert } from '@/lib/my-move-plan/plan-sync';
import { loadMyMovePlan, MOVE_VIEWER_EVENT, MY_MOVE_PLAN_EVENT, saveMyMovePlan } from '@/lib/my-move-plan/storage';
import { planWorkspaceHref } from '@/lib/my-move-plan/return-path';
import {
  archiveCloudMovePlanAction,
  deleteCloudMovePlanAction,
  listCloudMovePlansAction,
  upsertCloudMovePlanAction,
} from '@/actions/move-plans';
import { cn } from '@/lib/utils';

type Props = {
  /**
   * Dashboard embedding mode:
   * - full featured plan cards as the visual priority
   * - not a thin strip
   */
  compact?: boolean;
  /** Optional: notify parent when plan count is known (for layout hierarchy). */
  onPlanCount?: (count: number) => void;
};

function planCardsMatch(prev: MovePlanRecord[], next: MovePlanRecord[]): boolean {
  if (prev.length !== next.length) return false;
  return prev.every((record, index) => {
    const other = next[index];
    return record.id === other.id
      && record.archived === other.archived
      && record.name === other.name
      && JSON.stringify(record.plan.shortlist) === JSON.stringify(other.plan.shortlist)
      && JSON.stringify(record.plan.inventory) === JSON.stringify(other.plan.inventory)
      && record.plan.fromPlace?.label === other.plan.fromPlace?.label
      && record.plan.toPlace?.label === other.plan.toPlace?.label
      && record.plan.drivingMiles === other.plan.drivingMiles;
  });
}

export function MyMoveReports({ compact = false, onPlanCount }: Props) {
  const router = useRouter();
  const { user, openSaveModal } = useSaveMyMove();
  const [plans, setPlans] = useState<MovePlanRecord[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [hydrated, setHydrated] = useState(false);
  const [cloudPlansWarning, setCloudPlansWarning] = useState<string | null>(null);
  const [cloudRetryToken, setCloudRetryToken] = useState(0);

  const refresh = useCallback(() => {
    // Capture current wizard session into library if meaningful
    snapshotSessionPlanToLibrary();
    setPlans(listLocalPlans({ includeArchived: showArchived }));
  }, [showArchived]);

  useEffect(() => {
    refresh();
    setHydrated(true);
  }, [refresh]);

  // Re-read the library when the wizard saves. Read-only: do not snapshot or write,
  // or the plan-changed event would fire again.
  useEffect(() => {
    let cancelled = false;
    const readLibrary = () => {
      // The plan event also reloads the open workspace. Update the card after
      // that save finishes, and never write the library from this listener.
      queueMicrotask(() => {
        if (cancelled) return;
        const next = listLocalPlans({ includeArchived: showArchived });
        setPlans((prev) => (planCardsMatch(prev, next) ? prev : next));
      });
    };
    const onStorage = (event: StorageEvent) => {
      if (
        event.key !== null &&
        event.key !== PLAN_LIBRARY_KEY &&
        event.key !== ACTIVE_PLAN_ID_KEY &&
        !event.key.startsWith(`${PLAN_LIBRARY_KEY}::`)
      ) {
        return;
      }
      readLibrary();
    };
    window.addEventListener(MY_MOVE_PLAN_EVENT, readLibrary);
    window.addEventListener('storage', onStorage);
    return () => {
      cancelled = true;
      window.removeEventListener(MY_MOVE_PLAN_EVENT, readLibrary);
      window.removeEventListener('storage', onStorage);
    };
  }, [showArchived]);

  useEffect(() => {
    const onViewer = () => {
      setPlans(listLocalPlans({ includeArchived: showArchived }));
    };
    window.addEventListener(MOVE_VIEWER_EVENT, onViewer);
    return () => window.removeEventListener(MOVE_VIEWER_EVENT, onViewer);
  }, [showArchived]);

  // Pull cloud plans when signed in — soft-fail keeps local/guest plans (empty = success)
  useEffect(() => {
    if (!user) {
      setCloudPlansWarning(null);
      setPlans(listLocalPlans({ includeArchived: showArchived }));
      return;
    }
    const expectedAccountId = user.id;
    let cancelled = false;
    startTransition(async () => {
      try {
        // Post-SSO: one soft retry if session not on server yet
        let cloud: Awaited<ReturnType<typeof listCloudMovePlansAction>>['plans'] = [];
        let listedFor: string | null = null;
        let error: string | undefined;
        for (let attempt = 0; attempt < 2; attempt++) {
          const res = await listCloudMovePlansAction({ includeArchived: true });
          cloud = res.plans;
          listedFor = res.accountId ?? null;
          error = res.error;
          if (!error) break;
          if (attempt === 0 && /JWT|auth|401|session/i.test(error)) {
            await new Promise((r) => setTimeout(r, 450));
            continue;
          }
          break;
        }
        if (cancelled) return;
        if (!cloudListMatchesTab(activeAccountPartition(), listedFor)) {
          setPlans(listLocalPlans({ includeArchived: showArchived }));
          return;
        }
        if (error) {
          console.warn('[MyMoveReports] cloud list soft-fail', error);
          setCloudPlansWarning('Cloud plans unavailable. Local plans on this device still work.');
        } else {
          setCloudPlansWarning(null);
        }
        // Empty cloud array is success — never treat as error
        if (!error) {
          if (cloud.length) mergeCloudPlansIntoLocal(cloud, { listedForAccountId: listedFor });
          const local = listLocalPlans({ includeArchived: true });
          for (const p of localPlansToInsert(local, cloud, expectedAccountId)) {
            if (uploadStopped(expectedAccountId, activeAccountPartition())) break;
            const res = await upsertCloudMovePlanAction({
              name: p.name,
              plan: { ...p.plan, devicePlanId: p.id },
              archived: p.archived,
              expectedAccountId,
            });
            if (!res.success) {
              if (res.error === 'account_mismatch') break;
              continue;
            }
            if (res.cloudId) upsertLocalWithCloudId(p.id, res.cloudId, expectedAccountId);
          }
        }
        if (!cancelled) {
          setPlans(listLocalPlans({ includeArchived: showArchived }));
        }
      } catch (err) {
        console.error('[MyMoveReports] cloud sync', err);
        if (!cancelled) {
          setCloudPlansWarning('Cloud plans unavailable. Local plans on this device still work.');
          setPlans(listLocalPlans({ includeArchived: showArchived }));
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user, showArchived, cloudRetryToken]);

  const visible = useMemo(
    () =>
      showArchived ? plans : plans.filter((p) => !p.archived),
    [plans, showArchived]
  );

  useEffect(() => {
    if (!hydrated) return;
    onPlanCount?.(visible.length);
  }, [hydrated, visible.length, onPlanCount]);

  /**
   * Primary CTAs stay on Move HQ workspace (/my-move/plans/[id]).
   * Homepage wizard is only via explicit secondary link on that page.
   */
  function openPlan(
    id: string,
    opts?: { step?: 'report' | 'inventory' | 'shortlist'; send?: boolean }
  ) {
    const record = openPlanInSession(id);
    if (!record) {
      toast.error('Plan not found');
      return;
    }
    if (opts?.step) {
      saveMyMovePlan({ ...record.plan, step: opts.step }, { owner: record.owner ?? null });
    }
    router.push(
      planWorkspaceHref(id, {
        step: opts?.step,
        send: opts?.send,
      })
    );
  }

  async function handleDelete(id: string, cloudId?: string | null) {
    if (!window.confirm('Delete this move plan permanently?')) return;
    const outcome = await deleteDevicePlanAfterAccount({
      cloudId,
      signedIn: Boolean(user),
      deleteAccount: deleteCloudMovePlanAction,
      deleteDevice: () => deleteLocalPlan(id),
    });
    if (outcome === 'kept') {
      toast.error('The account did not delete this plan. It is still on this device.');
      setMenuId(null);
      return;
    }
    refresh();
    toast.success('Plan deleted');
    setMenuId(null);
  }

  async function handleArchive(id: string, archived: boolean, cloudId?: string | null) {
    const outcome = await archiveDevicePlanAfterAccount({
      cloudId,
      signedIn: Boolean(user),
      archived,
      archiveAccount: archiveCloudMovePlanAction,
      archiveDevice: () => archiveLocalPlan(id, archived),
    });
    if (outcome === 'kept') {
      toast.error('The account did not change this plan. This device copy is unchanged.');
      setMenuId(null);
      return;
    }
    refresh();
    toast.success(archived ? 'Plan archived' : 'Plan restored');
    setMenuId(null);
  }

  async function handleRename(id: string, cloudId?: string | null) {
    const current = plans.find((p) => p.id === id);
    const next = window.prompt('Rename plan', current?.name ?? '');
    const name = next?.trim();
    if (!name || !current) return;
    const outcome = await renameDevicePlanAfterAccount({
      cloudId: cloudId ?? current.cloudId,
      signedIn: Boolean(user),
      name,
      plan: current.plan,
      archived: current.archived,
      renameAccount: (payload) => upsertCloudMovePlanAction({ ...payload, expectedAccountId: user!.id }),
      renameDevice: (nextCloudId) => {
        renameLocalPlan(id, name);
        if (nextCloudId) upsertLocalWithCloudId(id, nextCloudId, user!.id);
      },
    });
    if (outcome === 'kept') {
      toast.error('The account did not rename this plan. This device name is unchanged.');
      setMenuId(null);
      return;
    }
    refresh();
    toast.success('Plan renamed');
    setMenuId(null);
  }

  function handleSyncNow() {
    if (!user) {
      openSaveModal({ redirectPath: '/my-move/reports', context: 'dashboard' });
      return;
    }
    const session = loadMyMovePlan();
    if (!session || (!session.fromPlace && !(session.inventory?.length))) {
      toast.message('Nothing to save yet', {
        description: 'Start a plan on the homepage first.',
      });
      return;
    }
    const activeId = getActivePlanId();
    const existing = activeId ? getLocalPlan(activeId) : null;
    startTransition(async () => {
      const outcome = await saveDevicePlanAfterAccount({
        saveAccount: () => upsertCloudMovePlanAction({
          cloudId: existing?.cloudId,
          name: existing?.name?.trim() || buildPlanName(session),
          plan: session,
          archived: existing?.archived ?? false,
          expectedAccountId: user.id,
        }),
        writeDevice: (cloudId) => {
          const rec = snapshotSessionPlanToLibrary({ claim: true });
          if (!rec) return false;
          upsertLocalWithCloudId(rec.id, cloudId, user.id);
          return true;
        },
      });
      if (outcome === 'kept') {
        toast.error('The account did not save this plan. This device copy is unchanged.');
        return;
      }
      if (outcome === 'account_only') {
        toast.error('The account saved this plan. This device copy was not updated.');
        return;
      }
      toast.success('Plan saved to your account');
      refresh();
    });
  }

  const cloudBanner =
    cloudPlansWarning && user ? (
      <div className="flex flex-col gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-amber-900">{cloudPlansWarning}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={pending}
          onClick={() => setCloudRetryToken((n) => n + 1)}
        >
          Retry
        </Button>
      </div>
    ) : null;

  if (!hydrated) {
    return (
      <div className="h-32 animate-pulse rounded-2xl border bg-muted/20" aria-busy="true" />
    );
  }

  if (compact) {
    const featured = visible.slice(0, 3);
    const hasPlans = featured.length > 0;

    return (
      <section
        aria-labelledby="move-plans-heading"
        className={cn(
          'relative overflow-hidden rounded-3xl border shadow-md',
          hasPlans
            ? 'border-primary/30 bg-gradient-to-br from-primary/[0.08] via-white to-primary/[0.03] shadow-[#FF5A1F]/5'
            : 'border-border/80 bg-card shadow-sm'
        )}
      >
        {/* Header */}
        <div className="relative flex flex-col gap-4 border-b border-black/5 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-6">
          <div className="flex gap-3 sm:gap-4">
            <span
              className={cn(
                'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white shadow-sm',
                hasPlans ? 'bg-[#FF5A1F] shadow-[#FF5A1F]/25' : 'bg-primary/90'
              )}
            >
              <FileText className="h-6 w-6" aria-hidden />
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#0A2540]/80">
                Primary · your work
              </p>
              <h2
                id="move-plans-heading"
                className="text-xl font-semibold tracking-tight text-[#0A2540] sm:text-2xl"
              >
                Move Plans &amp; Reports
              </h2>
              <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">
                {hasPlans
                  ? `${visible.length} plan${visible.length === 1 ? '' : 's'} ready — open any report to continue, email it to yourself, or refine inventory.`
                  : 'Plans you build on the homepage appear here with route, inventory, and shortlist in one place.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant={hasPlans ? 'outline' : 'default'} size="sm">
              <Link href="/#my-move-plan">Start a plan</Link>
            </Button>
            {hasPlans ? (
              <Button asChild size="sm" className="bg-[#FF5A1F] hover:bg-[#E04410]">
                <Link href="/my-move/reports">View all plans</Link>
              </Button>
            ) : (
              <Button asChild variant="outline" size="sm">
                <Link href="/my-move/reports">Open reports</Link>
              </Button>
            )}
          </div>
        </div>

        {cloudBanner ? <div className="px-5 pt-3 sm:px-6">{cloudBanner}</div> : null}

        {!hasPlans ? (
          <div className="px-5 py-8 text-center sm:px-6 sm:py-10">
            <p className="text-sm text-muted-foreground">
              No plans yet. Lock a route, shortlist movers, and build inventory on the homepage —
              your report becomes the centerpiece of Move HQ.
            </p>
            <Button asChild className="mt-4">
              <Link href="/#my-move-plan">Open My Move Plan wizard</Link>
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-black/5">
            {featured.map((record, idx) => {
              const stats = planStats(record.plan);
              const isPrimary = idx === 0;
              return (
                <li
                  key={record.id}
                  className={cn(
                    'px-4 py-5 sm:px-6',
                    isPrimary && 'bg-white/70 sm:bg-white/50'
                  )}
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {isPrimary ? (
                          <Badge className="bg-[#FF5A1F] hover:bg-[#FF5A1F]">Latest</Badge>
                        ) : null}
                        <h3 className="text-lg font-semibold tracking-tight text-foreground">
                          {record.name}
                        </h3>
                      </div>

                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
                        <span className="font-medium text-foreground">
                          {stats.routeFrom ?? 'Route TBD'}
                        </span>
                        {stats.routeTo ? (
                          <>
                            <span className="text-foreground/40">→</span>
                            <span className="font-medium text-foreground">{stats.routeTo}</span>
                          </>
                        ) : null}
                        {stats.drivingMiles ? (
                          <span className="tabular-nums text-xs">
                            · ~{stats.drivingMiles.toLocaleString()} mi
                          </span>
                        ) : null}
                      </p>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <div className="rounded-xl border bg-white/80 px-3 py-2.5 shadow-sm">
                          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            <Package className="h-3 w-3" /> Volume
                          </div>
                          <p className="mt-0.5 text-base font-semibold tabular-nums">
                            {stats.totalVolume > 0
                              ? `${stats.totalVolume.toLocaleString()} cu ft`
                              : '—'}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {stats.totalVolume > 0
                              ? `~${stats.weight.toLocaleString()} lbs · ${stats.totalItems} items`
                              : 'No inventory yet'}
                          </p>
                        </div>
                        <div className="rounded-xl border bg-white/80 px-3 py-2.5 shadow-sm">
                          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            <Truck className="h-3 w-3" /> Truck
                          </div>
                          <p className="mt-0.5 text-sm font-semibold leading-snug line-clamp-2">
                            {stats.totalVolume > 0 ? stats.truckLabel : '—'}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {stats.totalVolume > 0 ? stats.truckSize : 'Add inventory'}
                          </p>
                        </div>
                        <div className="col-span-2 rounded-xl border bg-white/80 px-3 py-2.5 shadow-sm sm:col-span-2">
                          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            <Users className="h-3 w-3" /> Shortlist
                          </div>
                          <p className="mt-0.5 text-sm font-semibold">
                            {stats.shortlistCount}/3 movers
                          </p>
                          <p className="line-clamp-1 text-[11px] text-muted-foreground">
                            {stats.shortlistNames.length
                              ? stats.shortlistNames.join(' · ')
                              : 'No movers shortlisted'}
                          </p>
                        </div>
                      </div>

                      <p className="text-[11px] text-muted-foreground">
                        Updated{' '}
                        {formatDistanceToNow(new Date(record.updatedAt), { addSuffix: true })}
                        <span className="mx-1.5 text-border">·</span>
                        Created{' '}
                        {formatDistanceToNow(new Date(record.createdAt), { addSuffix: true })}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center lg:w-44 lg:flex-col lg:items-stretch">
                      <Button
                        type="button"
                        className="w-full bg-[#FF5A1F] hover:bg-[#E04410] lg:flex-none"
                        onClick={() => openPlan(record.id)}
                      >
                        Open plan
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full gap-1.5"
                        onClick={() =>
                          openPlan(record.id, { step: 'report', send: true })
                        }
                      >
                        <Send className="h-3.5 w-3.5" />
                        Send report
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="w-full gap-1.5 text-muted-foreground"
                        onClick={() => openPlan(record.id, { step: 'inventory' })}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {hasPlans && visible.length > 3 ? (
          <div className="border-t border-black/5 px-5 py-3 text-center sm:px-6">
            <Link
              href="/my-move/reports"
              className="text-sm font-medium text-primary hover:underline"
            >
              View {visible.length - 3} more plan{visible.length - 3 === 1 ? '' : 's'} →
            </Link>
          </div>
        ) : null}
      </section>
    );
  }

  async function handleReportsSignOut() {
    clearQuoteCheckOnAccountExit();
    handleMoveAuthIdentity(null);
    try {
      const supabase = createBrowserSupabaseClient();
      if (supabase) {
        await supabase.auth.signOut({ scope: 'global' });
      }
    } catch {
      // still navigate
    }
    try {
      for (const key of Object.keys(window.localStorage)) {
        if (key.startsWith('sb-') && key.includes('auth')) {
          window.localStorage.removeItem(key);
        }
      }
    } catch {
      // private mode
    }
    window.location.assign('/');
  }

  return (
    <div className="space-y-6">
      {/* Auth chrome always visible on full reports page */}
      {user ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-primary/15 bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Signed in as{' '}
            <span className="ph-no-capture font-medium text-foreground break-all" data-ph-mask="">
              {user.email ?? 'Account'}
            </span>
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-2 shrink-0"
            onClick={() => void handleReportsSignOut()}
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Sign in to sync plans across devices. Guest plans stay on this device.
          </p>
          <Button
            type="button"
            size="sm"
            className="shrink-0"
            onClick={() =>
              openSaveModal({ redirectPath: '/my-move/reports', context: 'dashboard' })
            }
          >
            Sign in
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
            My Move Reports
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">
            Your move plans
          </h1>
          <p className="mt-2 max-w-2xl text-muted-foreground leading-relaxed">
            Every plan you build while exploring Move Trust Hub lives here — route, inventory,
            shortlist, and readiness. Open any plan to continue, re-send estimates, or edit.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={handleSyncNow} disabled={pending}>
            {user ? 'Save current plan' : 'Sign in to sync'}
          </Button>
          <Button asChild size="sm">
            <Link href="/#my-move-plan">Start new plan</Link>
          </Button>
        </div>
      </div>

      {cloudBanner}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setShowArchived(false)}
          className={cn(
            'rounded-full px-3 py-1 text-xs font-semibold transition-colors',
            !showArchived ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
          )}
        >
          Active
        </button>
        <button
          type="button"
          onClick={() => setShowArchived(true)}
          className={cn(
            'rounded-full px-3 py-1 text-xs font-semibold transition-colors',
            showArchived ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
          )}
        >
          Include archived
        </button>
        <span className="text-xs text-muted-foreground">
          {visible.length} plan{visible.length === 1 ? '' : 's'}
        </span>
      </div>

      {visible.length === 0 ? (
        <Card className="p-10 text-center">
          <FileText className="mx-auto h-10 w-10 text-muted-foreground/60" aria-hidden />
          <h2 className="mt-3 text-lg font-semibold">No move plans yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Build a free plan on the homepage — lock a route, shortlist movers, and document your
            inventory. Your report will show up here automatically.
          </p>
          <Button asChild className="mt-5">
            <Link href="/#my-move-plan">Open My Move Plan</Link>
          </Button>
        </Card>
      ) : (
        <ul className="grid gap-4">
          {visible.map((record) => {
            const stats = planStats(record.plan);
            const menuOpen = menuId === record.id;
            return (
              <li key={record.id}>
                <Card
                  className={cn(
                    'overflow-hidden transition-shadow hover:shadow-md',
                    record.archived && 'opacity-80'
                  )}
                >
                  <div className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-3">
                      <div className="flex flex-wrap items-start gap-2">
                        <h2 className="text-lg font-semibold tracking-tight">{record.name}</h2>
                        {record.archived ? (
                          <Badge variant="secondary">Archived</Badge>
                        ) : null}
                        {record.cloudId ? (
                          <Badge variant="outline" className="text-[10px]">
                            Synced
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px]">
                            This device
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-primary" aria-hidden />
                          {stats.routeFrom ?? 'Route TBD'}
                          {stats.routeTo ? (
                            <>
                              <span className="text-foreground/40">→</span>
                              {stats.routeTo}
                            </>
                          ) : null}
                        </span>
                        {stats.drivingMiles ? (
                          <span className="tabular-nums">
                            ~{stats.drivingMiles.toLocaleString()} mi
                          </span>
                        ) : null}
                      </div>

                      <div className="grid gap-2 sm:grid-cols-3">
                        <div className="rounded-xl border bg-muted/20 px-3 py-2">
                          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            <Package className="h-3 w-3" /> Inventory
                          </div>
                          <p className="mt-0.5 text-sm font-semibold tabular-nums">
                            {stats.totalVolume.toLocaleString()} cu ft
                          </p>
                          <p className="text-xs text-muted-foreground">
                            ~{stats.weight.toLocaleString()} lbs · {stats.totalItems} items
                          </p>
                        </div>
                        <div className="rounded-xl border bg-muted/20 px-3 py-2">
                          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            <Truck className="h-3 w-3" /> Truck
                          </div>
                          <p className="mt-0.5 text-sm font-semibold leading-snug">
                            {stats.totalVolume > 0 ? stats.truckLabel : '—'}
                          </p>
                          <p className="text-xs text-muted-foreground">{stats.truckSize}</p>
                        </div>
                        <div className="rounded-xl border bg-muted/20 px-3 py-2">
                          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            <Users className="h-3 w-3" /> Shortlist
                          </div>
                          <p className="mt-0.5 text-sm font-semibold">
                            {stats.shortlistCount}/3 movers
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {stats.shortlistNames.length
                              ? stats.shortlistNames.join(', ')
                              : 'None selected'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                        <span>
                          Updated{' '}
                          {formatDistanceToNow(new Date(record.updatedAt), { addSuffix: true })}
                        </span>
                        <span>
                          Created{' '}
                          {formatDistanceToNow(new Date(record.createdAt), { addSuffix: true })}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col gap-2 sm:min-w-[180px]">
                      <Button
                        type="button"
                        className="w-full"
                        onClick={() => openPlan(record.id)}
                      >
                        Open plan
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full gap-1"
                        onClick={() =>
                          openPlan(record.id, { step: 'report', send: true })
                        }
                      >
                        <Send className="h-3.5 w-3.5" />
                        Send report
                      </Button>
                      <div className="relative">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="w-full gap-1"
                          onClick={() => setMenuId(menuOpen ? null : record.id)}
                        >
                          <MoreHorizontal className="h-4 w-4" />
                          More
                        </Button>
                        {menuOpen ? (
                          <div className="absolute right-0 z-20 mt-1 w-48 overflow-hidden rounded-lg border bg-popover py-1 text-sm shadow-lg">
                            <button
                              type="button"
                              className="flex w-full items-center gap-2 px-3 py-2 hover:bg-muted"
                              onClick={() => openPlan(record.id, { step: 'inventory' })}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit plan
                            </button>
                            <button
                              type="button"
                              className="flex w-full items-center gap-2 px-3 py-2 hover:bg-muted"
                              onClick={() => handleRename(record.id, record.cloudId)}
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              className="flex w-full items-center gap-2 px-3 py-2 hover:bg-muted"
                              onClick={() =>
                                handleArchive(record.id, !record.archived, record.cloudId)
                              }
                            >
                              {record.archived ? (
                                <>
                                  <ArchiveRestore className="h-3.5 w-3.5" /> Restore
                                </>
                              ) : (
                                <>
                                  <Archive className="h-3.5 w-3.5" /> Archive
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              className="flex w-full items-center gap-2 px-3 py-2 text-destructive hover:bg-muted"
                              onClick={() => handleDelete(record.id, record.cloudId)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
