'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { User } from '@supabase/supabase-js';
import { createBrowserSupabaseClient } from '@/lib/supabase/client';
import { SaveMyMoveModal } from '@/components/save-my-move/save-my-move-modal';
import { LocalMergeDialog } from '@/components/save-my-move/local-merge-dialog';
import {
  hasLocalDataToMerge,
  isMergeDismissedForSession,
} from '@/lib/save-my-move/local-merge';
import { consumePendingSaveAction } from '@/lib/save-my-move/pending-action';
import type { SaveMyMoveContext } from '@/lib/save-my-move/types';
import { getCurrentPathForRedirect, sanitizePostLoginPath } from '@/lib/save-my-move/redirect';
import { usePostLoginRedirect } from '@/hooks/use-post-login-redirect';
import {
  getSavedMoverSlugsAction,
  saveComparisonAction,
  saveInventoryAction,
  saveMoverAction,
} from '@/actions/save-my-move';
import { getLocalSavedMoverSlugs } from '@/lib/save-my-move/local-shortlist';
import {
  applyExternalAuthStorageEvent,
  applyServerAccountPlanRelease,
  clearQuoteCheckOnAccountExit,
  handleMoveAuthIdentity,
  markIdentityCheckPending,
} from '@/lib/my-move-plan/account-tab';
import { ACCOUNT_PLAN_RELEASE_COOKIE } from '@/lib/save-my-move/account-plan-release-cookie';
import { applySlugRead } from '@/lib/save-my-move/saved-mover-reconciliation';
import {
  trackSaveMyMoveComparison,
  trackSaveMyMoveInventory,
} from '@/components/ga-events';
import { identifyTrustHubUser, resetTrustHubUser } from '@/lib/analytics/posthog/capture';
import { emailMoverDetailsClient } from '@/lib/save-my-move/email-mover-client';
import { toast } from 'sonner';

import { Ctx, type SaveMyMoveContextValue } from './save-my-move-context';
export { useSaveMyMove, useSaveMyMoveOptional } from './save-my-move-context';

export function SaveMyMoveProvider({ children, onValue }: { children?: React.ReactNode; onValue?: (value: SaveMyMoveContextValue) => void }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [savedMoverSlugs, setSavedMoverSlugs] = useState<Set<string>>(new Set());
  const [modalOpen, setModalOpen] = useState(false);
  const [redirectPath, setRedirectPath] = useState('/my-move');
  const [modalContext, setModalContext] = useState<SaveMyMoveContext>('dashboard');
  const [showMerge, setShowMerge] = useState(false);
  const slugEpoch = useRef(0);

  const appliedSlugEpoch = useRef(0);

  const markMoverSaved = useCallback((companySlug: string) => {
    setSavedMoverSlugs((prev) => new Set(prev).add(companySlug));
  }, []);

  const markMoverUnsaved = useCallback((companySlug: string) => {
    appliedSlugEpoch.current = ++slugEpoch.current;
    setSavedMoverSlugs((prev) => {
      if (!prev.has(companySlug)) return prev;
      const next = new Set(prev);
      next.delete(companySlug);
      return next;
    });
  }, []);

  const isMoverSaved = useCallback(
    (companySlug: string) => savedMoverSlugs.has(companySlug),
    [savedMoverSlugs]
  );

  const executePendingSaveAction = useCallback(async () => {
    const pending = consumePendingSaveAction();
    if (!pending) return;

    try {
      switch (pending.type) {
        case 'inventory': {
          await saveInventoryAction(pending.payload);
          const itemCount = pending.payload.inventory.reduce((s, i) => s + i.quantity, 0);
          trackSaveMyMoveInventory({ item_count: itemCount });
          toast.success('Inventory saved', {
            description: 'View it anytime in My Move.',
            action: {
              label: 'Open',
              onClick: () => {
                window.location.href = '/my-move';
              },
            },
          });
          break;
        }
        case 'mover': {
          const { addLocalSavedMover } = await import('@/lib/save-my-move/local-shortlist');
          addLocalSavedMover({
            companySlug: pending.payload.companySlug,
            companyName: pending.payload.companyName,
          });
          markMoverSaved(pending.payload.companySlug);
          const cloud = await saveMoverAction({ companySlug: pending.payload.companySlug });
          if (pending.payload.sendEmail) {
            const emailResult = await emailMoverDetailsClient(pending.payload.companySlug);
            if (emailResult.success) {
              toast.success(`We emailed you details about ${pending.payload.companyName}`);
            } else {
              toast.success(
                cloud.ok && cloud.cloud
                  ? `${pending.payload.companyName} saved to your shortlist`
                  : `${pending.payload.companyName} saved on this device`
              );
              toast.error(emailResult.error ?? 'Could not send email');
            }
          } else {
            toast.success(
              cloud.ok && cloud.cloud
                ? `${pending.payload.companyName} saved to your shortlist`
                : `${pending.payload.companyName} saved on this device`,
              cloud.ok && cloud.cloud
                ? undefined
                : { description: 'Cloud sync unavailable — local shortlist kept.' }
            );
          }
          break;
        }
        case 'comparison': {
          await saveComparisonAction({ companySlugs: pending.payload.companySlugs });
          trackSaveMyMoveComparison({ mover_count: pending.payload.companySlugs.length });
          toast.success('Comparison saved to My Move');
          break;
        }
      }
    } catch {
      toast.error('Could not complete your save — try again from the page');
    }
  }, [markMoverSaved]);

  useEffect(() => {
    let cancelled = false;
    const generation = ++slugEpoch.current;

    const local = getLocalSavedMoverSlugs();
    if (!user) {
      appliedSlugEpoch.current = generation;
      setSavedMoverSlugs(new Set(local));
      return () => {
        cancelled = true;
      };
    }

    getSavedMoverSlugsAction()
      .then((result) => {
        if (cancelled) return;
        const decision = applySlugRead({
          generation,
          appliedGeneration: appliedSlugEpoch.current,
          accountSlugs: result.ok ? result.slugs : null,
          deviceSlugs: getLocalSavedMoverSlugs(),
        });
        if (decision.ignored) return;
        appliedSlugEpoch.current = decision.appliedGeneration;
        setSavedMoverSlugs(new Set(decision.layers.savedControlSlugs));
      })
      .catch(() => {
        if (cancelled) return;
        const decision = applySlugRead({
          generation,
          appliedGeneration: appliedSlugEpoch.current,
          accountSlugs: null,
          deviceSlugs: getLocalSavedMoverSlugs(),
        });
        if (decision.ignored) return;
        appliedSlugEpoch.current = decision.appliedGeneration;
        setSavedMoverSlugs(new Set(decision.layers.savedControlSlugs));
      });

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  useEffect(() => {
    let cancelled = false;
    const supabase = createBrowserSupabaseClient();
    const recheckSignedInAccount = () => {
      markIdentityCheckPending();
      applyServerAccountPlanRelease(document.cookie, () => {
        document.cookie = `${ACCOUNT_PLAN_RELEASE_COOKIE}=; Path=/; Max-Age=0`;
      });
      if (!supabase) {
        handleMoveAuthIdentity(null);
        setLoading(false);
        return;
      }
      void supabase.auth.getUser().then(({ data }) => {
        if (cancelled) return;
        handleMoveAuthIdentity(data.user?.id ?? null);
        setUser(data.user ?? null);
        setLoading(false);
      });
    };
    const onStorage = (event: StorageEvent) => {
      if (applyExternalAuthStorageEvent(event.key, event.newValue)) {
        setUser(null);
        resetTrustHubUser();
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') recheckSignedInAccount();
    };
    recheckSignedInAccount();
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', recheckSignedInAccount);
    window.addEventListener('pageshow', recheckSignedInAccount);
    document.addEventListener('visibilitychange', onVisible);

    if (!supabase) {
      return () => {
        cancelled = true;
        window.removeEventListener('storage', onStorage);
        window.removeEventListener('focus', recheckSignedInAccount);
        window.removeEventListener('pageshow', recheckSignedInAccount);
        document.removeEventListener('visibilitychange', onVisible);
      };
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      const nextUser = session?.user ?? null;
      if (event === 'SIGNED_OUT') {
        clearQuoteCheckOnAccountExit();
        handleMoveAuthIdentity(null);
        resetTrustHubUser();
      } else if (
        nextUser &&
        (event === 'SIGNED_IN' || event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED')
      ) {
        handleMoveAuthIdentity(nextUser.id);
        identifyTrustHubUser(nextUser.id);
      } else if (event === 'INITIAL_SESSION') {
        identifyTrustHubUser(nextUser?.id);
      }
      setUser(nextUser);
      if (nextUser && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) {
        void executePendingSaveAction();
        if (hasLocalDataToMerge() && !isMergeDismissedForSession()) {
          setShowMerge(true);
        }
      }
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', recheckSignedInAccount);
      window.removeEventListener('pageshow', recheckSignedInAccount);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [executePendingSaveAction]);

  usePostLoginRedirect(user);

  const openSaveModal = useCallback(
    (opts?: { redirectPath?: string; context?: SaveMyMoveContext }) => {
      const path = sanitizePostLoginPath(
        opts?.redirectPath ?? getCurrentPathForRedirect()
      );
      setRedirectPath(path);
      setModalContext(opts?.context ?? 'dashboard');
      setModalOpen(true);
    },
    []
  );

  const requireAuth = useCallback(
    (opts?: { redirectPath?: string; context?: SaveMyMoveContext }) => {
      if (loading) return false;
      if (user) return true;
      openSaveModal(opts);
      return false;
    },
    [loading, user, openSaveModal]
  );

  // Resume a stashed save if auth resolved after the user clicked save during loading.
  useEffect(() => {
    if (!loading && user) {
      void executePendingSaveAction();
    }
  }, [loading, user, executePendingSaveAction]);

  const value = useMemo(
    () => ({
      user,
      loading,
      savedMoverSlugs,
      isMoverSaved,
      markMoverSaved,
      markMoverUnsaved,
      openSaveModal,
      requireAuth,
    }),
    [user, loading, savedMoverSlugs, isMoverSaved, markMoverSaved, markMoverUnsaved, openSaveModal, requireAuth]
  );

  useEffect(() => { onValue?.(value); }, [onValue, value]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <SaveMyMoveModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        redirectPath={redirectPath}
        context={modalContext}
      />
      {user && (
        <LocalMergeDialog open={showMerge} onOpenChange={setShowMerge} />
      )}
    </Ctx.Provider>
  );
}