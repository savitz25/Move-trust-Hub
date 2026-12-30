'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { listCloudMovePlansAction } from '@/actions/move-plans';
import {
  buildWelcomeBackSummary,
  pickWelcomeBackPlan,
  welcomeBackRouteText,
  type WelcomeBackSummary,
} from '@/lib/home/welcome-back';
import { welcomeCloudListApplies, welcomeSavedRowVisible } from '@/lib/my-move-plan/account-upload';
import { MOVE_VIEWER_EVENT } from '@/lib/my-move-plan/storage';
import { MY_MOVE_PLAN_STORAGE_KEY, type MyMovePlanState } from '@/lib/my-move-plan/types';
import { activeAccountPartition } from '@/lib/save-my-move/device-partition';

/** Same keys as lib/my-move-plan/plan-library (not imported, to keep this bundle small). */
const PLAN_LIBRARY_KEY = 'mth-my-move-plans-library-v1';
const ACTIVE_PLAN_ID_KEY = 'mth-my-move-plan-active-id';
const DISMISS_KEY = 'mth-home-welcome-back-dismissed';

/** A Supabase session cookie (not the PKCE code verifier). */
const AUTH_COOKIE = /(?:^|;\s*)sb-[^=;\s]+-auth-token(?:\.\d+)?=/;

function readJson(storage: Storage, key: string): unknown {
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function readLocalSummary(): WelcomeBackSummary | null {
  const parsed = readJson(window.sessionStorage, MY_MOVE_PLAN_STORAGE_KEY);
  const sessionPlan = parsed && typeof parsed === 'object' ? (parsed as MyMovePlanState) : null;
  const sessionOwner = sessionPlan?.planOwner;
  const session = sessionOwner && sessionOwner !== 'guest' && sessionOwner !== activeAccountPartition()
    ? null
    : sessionPlan;
  const library = readJson(window.localStorage, PLAN_LIBRARY_KEY);
  let activePlanId: string | null = null;
  try {
    activePlanId = window.localStorage.getItem(ACTIVE_PLAN_ID_KEY);
  } catch {
    activePlanId = null;
  }
  const viewerAccountId = activeAccountPartition();
  const savedPlans = (Array.isArray(library) ? library : [])
    .filter(
      (row): row is {
        id: string;
        plan: MyMovePlanState;
        updatedAt: string;
        archived?: boolean;
        owner?: string | null;
        cloudId?: string | null;
      } => Boolean(row) && typeof row.id === 'string' && Boolean(row.plan) && !row.archived
    )
    .filter((row) => welcomeSavedRowVisible(row, viewerAccountId))
    .map((row) => ({ id: row.id, plan: row.plan, updatedAt: String(row.updatedAt ?? '') }));
  const plan = pickWelcomeBackPlan({
    sessionPlan: session,
    activePlanId,
    savedPlans,
  });
  return buildWelcomeBackSummary(plan);
}

/**
 * Slim bar for returning visitors with saved My Move data. Renders nothing on
 * the server and for first-time visitors.
 */
export function HomeWelcomeBackBar() {
  const [summary, setSummary] = useState<WelcomeBackSummary | null>(null);

  useEffect(() => {
    let cancelled = false;
    try {
      if (window.sessionStorage.getItem(DISMISS_KEY) === '1') return;
    } catch {
      // storage blocked: continue
    }

    const apply = () => {
      const local = readLocalSummary();
      if (local) {
        setSummary(local);
        return;
      }
      setSummary(null);

      // Signed-in visitors on a new device: read their own saved plans.
      if (!AUTH_COOKIE.test(document.cookie)) return;
      listCloudMovePlansAction()
        .then(({ plans, accountId }) => {
          if (cancelled || !welcomeCloudListApplies(accountId)) return;
          const plan = pickWelcomeBackPlan({
            sessionPlan: null,
            activePlanId: null,
            savedPlans: plans
              .filter((row) => !row.archived)
              .map((row) => ({ id: row.id, plan: row.plan, updatedAt: row.updated_at })),
          });
          setSummary(buildWelcomeBackSummary(plan));
        })
        .catch(() => {
          // No bar when the account read fails.
        });
    };
    apply();
    window.addEventListener(MOVE_VIEWER_EVENT, apply);
    window.addEventListener('focus', apply);
    window.addEventListener('pageshow', apply);
    return () => {
      cancelled = true;
      window.removeEventListener(MOVE_VIEWER_EVENT, apply);
      window.removeEventListener('focus', apply);
      window.removeEventListener('pageshow', apply);
    };
  }, []);

  if (!summary) return null;

  const dismiss = () => {
    setSummary(null);
    try {
      window.sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="border-b border-primary/20 bg-[#0A2540] text-white"
      data-welcome-back
      role="region"
      aria-label="Welcome back"
    >
      <div className="move-section-inner flex items-center gap-3 py-2 text-sm">
        <p className="min-w-0 truncate">
          <span className="font-semibold">Welcome back.</span>{' '}
          <span data-welcome-back-route>{welcomeBackRouteText(summary)}</span>
          <span aria-hidden> · </span>
          <span data-welcome-back-steps className="tabular-nums">
            {summary.completedSteps} of {summary.totalSteps} steps
          </span>
          <span aria-hidden> · </span>
        </p>
        <Link
          prefetch={false}
          href="/my-move"
          className="shrink-0 rounded-md bg-white/10 px-3 py-1 font-semibold text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          data-welcome-back-continue
        >
          Continue →
        </Link>
        <button
          type="button"
          onClick={dismiss}
          className="ml-auto shrink-0 rounded p-1 text-white/70 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          aria-label="Hide welcome back bar"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
