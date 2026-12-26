'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { MyMovePlanWizard } from '@/components/my-move-plan/my-move-plan-wizard';
import {
  detachActivePlanForNewRoute,
  ensureActivePlanInSession,
  saveActiveGuestPlan,
} from '@/lib/my-move-plan/active-plan';
import {
  incomingRouteConflicts,
  nextMoveAction,
  planHasSavedWork,
  workspaceProgress,
} from '@/lib/my-move-plan/connect';
import { MOVE_VIEWER_EVENT, MY_MOVE_PLAN_EVENT } from '@/lib/my-move-plan/storage';
import type { MyMovePlanState, MyMovePlanStep } from '@/lib/my-move-plan/types';

type Props = {
  initialFrom?: string;
  initialTo?: string;
};

/**
 * One device-local view of the route, inventory, shortlist, and Quote Check findings.
 * A new from/to search does not replace a plan that already has saved work.
 */
export function ConnectedMoveWorkspace({ initialFrom = '', initialTo = '' }: Props) {
  const [plan, setPlan] = useState<MyMovePlanState | null>(null);
  const [ready, setReady] = useState(false);
  const [conflict, setConflict] = useState<{ from: string; to: string } | null>(null);
  const [showWizard, setShowWizard] = useState(false);
  const [ignoreRoute, setIgnoreRoute] = useState(false);
  const [wizardFrom, setWizardFrom] = useState('');
  const [wizardTo, setWizardTo] = useState('');
  const [wizardKey, setWizardKey] = useState(0);

  const reload = useCallback(() => {
    const active = ensureActivePlanInSession();
    setPlan(active);
    return active;
  }, []);

  useEffect(() => {
    const active = reload();
    const fromQ = initialFrom.trim();
    const toQ = initialTo.trim();
    if (incomingRouteConflicts(active, fromQ, toQ)) {
      setConflict({ from: fromQ, to: toQ });
      setIgnoreRoute(true);
      setWizardFrom('');
      setWizardTo('');
      setShowWizard(planHasSavedWork(active));
    } else {
      setConflict(null);
      setIgnoreRoute(false);
      setWizardFrom(fromQ);
      setWizardTo(toQ);
      setShowWizard(Boolean(fromQ || toQ || planHasSavedWork(active)));
    }
    setReady(true);
    const onUpdate = () => {
      reload();
    };
    const onViewer = () => {
      const active = reload();
      if (!planHasSavedWork(active)) {
        setShowWizard(false);
        setWizardFrom('');
        setWizardTo('');
        setWizardKey((key) => key + 1);
      }
    };
    window.addEventListener(MY_MOVE_PLAN_EVENT, onUpdate);
    window.addEventListener(MOVE_VIEWER_EVENT, onViewer);
    window.addEventListener('focus', onUpdate);
    return () => {
      window.removeEventListener(MY_MOVE_PLAN_EVENT, onUpdate);
      window.removeEventListener(MOVE_VIEWER_EVENT, onViewer);
      window.removeEventListener('focus', onUpdate);
    };
  }, [initialFrom, initialTo, reload]);

  function keepPlan() {
    const url = new URL(window.location.href);
    url.searchParams.delete('from');
    url.searchParams.delete('to');
    const next = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(null, '', next);
    setConflict(null);
    setIgnoreRoute(true);
    setWizardFrom('');
    setWizardTo('');
    setShowWizard(true);
    reload();
  }

  function startNewPlan() {
    detachActivePlanForNewRoute();
    setPlan(null);
    setConflict(null);
    setIgnoreRoute(false);
    setWizardFrom(initialFrom.trim());
    setWizardTo(initialTo.trim());
    setShowWizard(true);
    setWizardKey((key) => key + 1);
  }

  function openPlanStep(step: Extract<MyMovePlanStep, 'route' | 'shortlist'>) {
    const current = ensureActivePlanInSession();
    if (current && planHasSavedWork(current)) {
      saveActiveGuestPlan({ ...current, step });
    }
    setIgnoreRoute(true);
    setWizardFrom('');
    setWizardTo('');
    setShowWizard(true);
    setWizardKey((key) => key + 1);
    window.requestAnimationFrame(() => {
      document.getElementById('my-move-plan')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  const progress = workspaceProgress(plan);
  const next = nextMoveAction(plan);
  const incomingLabel = [conflict?.from, conflict?.to].filter(Boolean).join(' → ');

  return (
    <div className="space-y-6" data-my-move-workspace="connected">
      {conflict ? (
        <div
          className="rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:p-5"
          data-route-conflict="pending"
        >
          <h2 className="text-base font-semibold text-amber-950">Keep your saved plan?</h2>
          <p className="mt-1 text-sm leading-relaxed text-amber-950/90">
            You already have a plan on this device
            {progress.routeSet ? ` (${progress.route})` : ''}. Searching for {incomingLabel} does not
            replace it. The previous plan stays on this device either way.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <Button type="button" onClick={keepPlan} data-route-choice="keep">
              Keep this plan
            </Button>
            <Button type="button" variant="outline" onClick={startNewPlan} data-route-choice="new">
              Start a new plan{incomingLabel ? ` for ${incomingLabel}` : ''}
            </Button>
          </div>
        </div>
      ) : null}

      <section className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5" aria-label="Move progress">
        <h2 className="text-lg font-semibold tracking-tight">Your move</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Inventory, shortlist, and quote flags stay together on this device. Sign-in is only for
          copying them to another device.
        </p>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Route</dt>
            <dd className="mt-0.5 text-sm font-medium" data-progress-route>
              {progress.route}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Inventory</dt>
            <dd className="mt-0.5 text-sm font-medium" data-progress-inventory>
              {progress.inventoryDone
                ? `Done · ${progress.inventoryCount} item${progress.inventoryCount === 1 ? '' : 's'}`
                : 'Not done'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Shortlist</dt>
            <dd className="mt-0.5 text-sm font-medium" data-progress-shortlist>
              {progress.shortlistCount}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Estimates checked
            </dt>
            <dd className="mt-0.5 text-sm font-medium" data-progress-estimates>
              {progress.estimatesChecked}
            </dd>
          </div>
        </dl>

        {progress.shortlistNames.length > 0 ? (
          <div className="mt-4">
            <h3 className="text-sm font-semibold">Shortlisted movers</h3>
            <ul className="mt-2 space-y-1 text-sm" data-shortlist>
              {plan?.shortlist.map((mover, index) => (
                <li key={`${mover.slug || mover.name}-${index}`}>
                  {mover.slug ? (
                    <Link href={`/companies/${mover.slug}`} className="font-medium text-primary hover:underline">
                      {mover.name}
                    </Link>
                  ) : (
                    <span className="font-medium">{mover.name}</span>
                  )}
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => openPlanStep('shortlist')}
            >
              Continue shortlist
            </Button>
          </div>
        ) : null}

        <div className="mt-4" id="my-move-findings">
          <h3 className="text-sm font-semibold">Quote Check findings</h3>
          {progress.findingTitles.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm" data-quote-findings>
              {progress.findingTitles.map((title, index) => (
                <li key={`${title}-${index}`}>{title}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground" data-quote-findings>
              None saved yet.
            </p>
          )}
        </div>

        <div className="mt-4 rounded-xl border border-primary/20 bg-primary/5 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">Next action</p>
          <p className="mt-1 text-sm text-muted-foreground">{next.description}</p>
          {next.href ? (
            <Button asChild className="mt-3">
              <Link href={next.href} data-next-action={next.id}>
                {next.label}
              </Link>
            </Button>
          ) : (
            <Button
              type="button"
              className="mt-3"
              data-next-action={next.id}
              onClick={() => openPlanStep(next.id === 'shortlist' ? 'shortlist' : 'route')}
            >
              {next.label}
            </Button>
          )}
        </div>
      </section>

      {ready && showWizard ? (
        <MyMovePlanWizard
          key={wizardKey}
          initialFrom={wizardFrom}
          initialTo={wizardTo}
          ignoreRouteQuery={ignoreRoute}
          planReturnPath="/my-move"
        />
      ) : ready ? (
        <p className="text-sm text-muted-foreground">
          <button
            type="button"
            className="font-medium text-primary hover:underline"
            onClick={() => {
              setShowWizard(true);
              setIgnoreRoute(true);
            }}
          >
            Start from a route
          </button>{' '}
          if you already know where you are moving.
        </p>
      ) : null}
    </div>
  );
}
