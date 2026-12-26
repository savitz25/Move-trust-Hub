'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Navigation,
  Route,
  Sparkles,
  Truck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { StarRating } from '@/components/ui/star-rating';
import { EditorialReviewVolume } from '@/components/trust/editorial-review-volume';
import {
  LocationPlaceInput,
  type ConfirmedPlace,
} from '@/components/location/location-place-input';
import { useSaveMyMove } from '@/components/save-my-move/save-my-move-provider';
import {
  MY_MOVE_PASSWORD_ENABLED_KEY,
  MY_MOVE_PASSWORD_PROMPT_DISMISSED_KEY,
} from '@/lib/save-my-move/password-meta';
import { PORTAL_PASSWORD_ENABLED_KEY } from '@/lib/portal/password-meta';
import { stashPendingSaveAction } from '@/lib/save-my-move/pending-action';
import {
  buildCompanyProfileHref,
  storeCompanyReturnPath,
} from '@/lib/directory/profile-back-link';
import type { HomeRouteMover, HomeRouteResult } from '@/lib/home/resolve-route-from-zip';
import { shortlistAreaState } from '@/lib/home/shortlist-empty';
import {
  MOVE_PRESETS,
  type MovePresetId,
} from '@/lib/moving-calculator/move-presets';
import {
  estimateWeight,
  getMoveRecommendation,
} from '@/lib/moving-calculator/estimates';
import { createPlanInventoryFromPreset, planInventoryTotals } from '@/lib/my-move-plan/inventory';
import {
  buildFullPlanClipboard,
  buildOutreachEmail,
} from '@/lib/my-move-plan/outreach';
import {
  consumePendingWizardOutreach,
  stashPendingWizardOutreach,
} from '@/lib/my-move-plan/pending-outreach';
import {
  consumePendingEmailMoveReport,
  peekPendingEmailMoveReport,
  stashPendingEmailMoveReport,
} from '@/lib/my-move-plan/pending-email-report';
import { buildPlanName } from '@/lib/my-move-plan/plan-library';
import {
  MY_MOVE_PLAN_RETURN_PATH,
  MY_MOVE_PLAN_SECTION_ID,
} from '@/lib/my-move-plan/return-path';
import {
  computeMoveReadiness,
  phaseProgress,
  stepToPhase,
} from '@/lib/my-move-plan/readiness';
import { ensureActivePlanInSession, planShownOnReturn } from '@/lib/my-move-plan/active-plan';
import { incomingRouteConflicts } from '@/lib/my-move-plan/connect';
import { readAccountEpoch } from '@/lib/my-move-plan/plan-owner';
import { loadMyMovePlan, MOVE_VIEWER_EVENT, readTabCopyId, saveMyMovePlan } from '@/lib/my-move-plan/storage';
import { upsertActivePlanFromState } from '@/lib/my-move-plan/plan-library';
import type {
  MyMovePlanState,
  MyMovePlanStep,
  PlanInventoryItem,
  PlanQuoteCheckSummary,
} from '@/lib/my-move-plan/types';
import {
  CALCULATOR_FROM_PLAN_HREF,
  seedCalculatorFromPlan,
} from '@/lib/my-move-plan/calculator-bridge';
import { ReportReadyStep } from '@/components/my-move-plan/report-ready-step';
import { ErrorBoundary } from '@/components/error-boundary';
import { useCalculatorStore } from '@/store/calculator-store';
import { cn } from '@/lib/utils';
import { SHARED_BRIEF_SENTENCE } from '@/lib/my-move-plan/book-copy';
import {
  continueBlockedReason,
  inspectPrefillPlace,
  type PrefillInspection,
} from '@/lib/my-move-plan/prefill-place';
import type { PlaceSearchHit } from '@/lib/geo/us-place-types';
import { homeRouteQuery } from '@/lib/my-move-plan/route-query';

type RouteResponse = HomeRouteResult & {
  drivingMiles?: number | null;
  error?: string;
};

const PRESET_OPTIONS = MOVE_PRESETS.filter((p) => p.id !== 'custom');
const SHORTLIST_PAGE_SIZE = 10;

function hasReportedRating(mover: { overallRating?: number; reviewCount?: number }): boolean {
  return Number(mover.overallRating) > 0 && Number(mover.reviewCount) > 0;
}

function pageSlice<T>(items: T[], page: number, size = SHORTLIST_PAGE_SIZE): T[] {
  const start = page * size;
  return items.slice(start, start + size);
}

function pageLabel(page: number, total: number, size = SHORTLIST_PAGE_SIZE): string {
  if (total <= 0) return '0 of 0';
  const start = page * size + 1;
  const end = Math.min(total, (page + 1) * size);
  return `${start}–${end} of ${total}`;
}

const PHASES = [
  { id: 'plan', label: 'Plan', hint: 'Route' },
  { id: 'build', label: 'Build', hint: 'Movers + load' },
  { id: 'book', label: 'Book', hint: 'Report' },
] as const;

const PHASE_SHELL: Record<
  'plan' | 'build' | 'book',
  { shell: string; progress: string; chip: string; eyebrow: string }
> = {
  plan: {
    shell:
      'border-sky-200/70 bg-gradient-to-b from-sky-50/90 via-white to-white shadow-sky-900/5',
    progress: 'bg-sky-600',
    chip: 'border-sky-200 bg-sky-50 text-sky-800',
    eyebrow: 'Plan · lock your route',
  },
  build: {
    shell:
      'border-violet-200/70 bg-gradient-to-b from-violet-50/80 via-white to-white shadow-violet-900/5',
    progress: 'bg-violet-600',
    chip: 'border-violet-200 bg-violet-50 text-violet-800',
    eyebrow: 'Build · shortlist & inventory',
  },
  book: {
    shell:
      'border-primary/30 bg-gradient-to-b from-primary/[0.07] via-white to-white shadow-[#FF5A1F]/5',
    progress: 'bg-[#FF5A1F]',
    chip: 'border-primary/25 bg-primary/5 text-[#0A2540]',
    eyebrow: 'Book · report & estimates',
  },
};

type WizardProps = {
  fallbackMovers?: HomeRouteMover[];
  /** Notify parent (homepage hero) when the wizard step changes. */
  onStepChange?: (step: MyMovePlanStep) => void;
  /**
   * When true, wizard is mounted on /my-move/plans/[id] (dashboard workspace),
   * not the homepage hero.
   */
  workspaceMode?: boolean;
  /**
   * Return path for company profile deep-links and post-auth redirects.
   * Defaults to homepage hash on marketing site; plan workspace overrides.
   */
  planReturnPath?: string;
  /** After hydrate, once, trigger email-me-report (dashboard Send report CTA). */
  autoSendReport?: boolean;
  /** Search prefill. A state name, city, or ZIP. */
  initialFrom?: string;
  initialTo?: string;
  /**
   * When true, a from/to query is not applied. Used when the visitor already
   * has a saved plan and has not chosen to start a new one.
   */
  ignoreRouteQuery?: boolean;
};

export function MyMovePlanWizard({
  fallbackMovers = [],
  onStepChange,
  workspaceMode = false,
  planReturnPath = MY_MOVE_PLAN_RETURN_PATH,
  autoSendReport = false,
  initialFrom = '',
  initialTo = '',
  ignoreRouteQuery = false,
}: WizardProps) {
  const fromId = useId();
  const toId = useId();
  const saveMyMove = useSaveMyMove();

  const [step, setStep] = useState<MyMovePlanStep>('route');
  const [fromText, setFromText] = useState(initialFrom ?? '');
  const [toText, setToText] = useState(initialTo ?? '');
  const [fromPlace, setFromPlace] = useState<ConfirmedPlace | null>(null);
  const [toPlace, setToPlace] = useState<ConfirmedPlace | null>(null);
  const [fromInspect, setFromInspect] = useState<PrefillInspection | null>(null);
  const [toInspect, setToInspect] = useState<PrefillInspection | null>(null);
  const [carrierPage, setCarrierPage] = useState(0);
  const [brokerPage, setBrokerPage] = useState(0);
  const [routeLoading, setRouteLoading] = useState(false);
  const [route, setRoute] = useState<RouteResponse | null>(null);
  const [drivingMiles, setDrivingMiles] = useState<number | null>(null);
  const [shortlist, setShortlist] = useState<HomeRouteMover[]>([]);
  const [preset, setPreset] = useState<MovePresetId | null>(null);
  const [inventory, setInventory] = useState<PlanInventoryItem[]>([]);
  const [quoteChecks, setQuoteChecks] = useState<PlanQuoteCheckSummary[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [emailPendingSlug, setEmailPendingSlug] = useState<string | null>(null);
  const [emailSending, setEmailSending] = useState(false);
  const [reportEmailed, setReportEmailed] = useState(false);
  const [emailedTo, setEmailedTo] = useState<string | null>(null);

  const routeAbort = useRef<AbortController | null>(null);
  const prefillAbort = useRef<AbortController | null>(null);
  /** Latest field text, so a late prefill lookup never overwrites the visitor's edit. */
  const prefillTextRef = useRef({ from: initialFrom ?? '', to: initialTo ?? '' });
  useEffect(() => {
    prefillTextRef.current = { from: fromText, to: toText };
  }, [fromText, toText]);
  useEffect(() => () => prefillAbort.current?.abort(), []);
  const epochRef = useRef<string | null>(null);
  if (epochRef.current === null) epochRef.current = readAccountEpoch();
  const skipPersistRef = useRef(false);
  /** The plan on screen, read when the page returns so a removed tab copy can be dropped. */
  const screenRef = useRef<MyMovePlanState | null>(null);
  /** Copy id this screen loaded. Null means this screen has no id. */
  const loadedCopyIdRef = useRef<string | null>(null);
  const clearShownPlan = useCallback(() => {
    loadedCopyIdRef.current = null;
    skipPersistRef.current = true;
    epochRef.current = readAccountEpoch();
    setStep('route');
    setFromText('');
    setToText('');
    setFromPlace(null);
    setToPlace(null);
    setDrivingMiles(null);
    setShortlist([]);
    setPreset(null);
    setInventory([]);
    setQuoteChecks([]);
    setRoute(null);
  }, []);
  const outreachHandledRef = useRef(false);
  const emailReportHandledRef = useRef(false);
  const pendingEmailModalOpenedRef = useRef(false);
  const autoSendHandledRef = useRef(false);
  const returnPath = planReturnPath || MY_MOVE_PLAN_RETURN_PATH;

  const applySavedPlan = useCallback((saved: ReturnType<typeof loadMyMovePlan>) => {
    if (!saved) return;
    if (saved.fromPlace) {
      setFromPlace(saved.fromPlace);
      setFromText(saved.fromPlace.label);
    }
    if (saved.toPlace) {
      setToPlace(saved.toPlace);
      setToText(saved.toPlace.label);
    } else if (saved.fromPlace) {
      setToPlace(null);
      setToText('');
    }
    if (saved.drivingMiles != null) setDrivingMiles(saved.drivingMiles);
    if (Array.isArray(saved.shortlist)) setShortlist(saved.shortlist);
    if (saved.preset !== undefined) setPreset(saved.preset);
    if (Array.isArray(saved.inventory)) setInventory(saved.inventory);
    setQuoteChecks(Array.isArray(saved.quoteChecks) ? saved.quoteChecks : []);
    if (saved.step) setStep(saved.step);
  }, []);

  const adoptShownPlan = useCallback((shown: 'clear' | 'keep' | MyMovePlanState) => {
    if (shown === 'clear') {
      clearShownPlan();
      return;
    }
    if (shown === 'keep') return;
    applySavedPlan(shown);
    loadedCopyIdRef.current = readTabCopyId();
  }, [applySavedPlan, clearShownPlan]);

  const resyncRefusedScreen = useCallback(() => {
    adoptShownPlan(planShownOnReturn(screenRef.current, loadedCopyIdRef.current));
  }, [adoptShownPlan]);

  const saveShownPlan = useCallback((snapshot: MyMovePlanState): boolean => {
    const expectedCopyId = loadedCopyIdRef.current;
    const record = upsertActivePlanFromState(snapshot, { expectedCopyId });
    if (!record) {
      resyncRefusedScreen();
      return false;
    }
    const saved = saveMyMovePlan(snapshot, { owner: record.owner ?? null, expectedCopyId });
    if (!saved) {
      resyncRefusedScreen();
      return false;
    }
    loadedCopyIdRef.current = readTabCopyId();
    return true;
  }, [resyncRefusedScreen]);

  // Resume session + scroll back after profile / calculator navigation
  useEffect(() => {
    const saved = ensureActivePlanInSession();
    const params = new URLSearchParams(window.location.search);
    const fromQ = (initialFrom || params.get('from') || '').trim();
    const toQ = (initialTo || params.get('to') || '').trim();
    const holdRoute = ignoreRouteQuery || incomingRouteConflicts(saved, fromQ, toQ);
    if (!holdRoute && (fromQ || toQ)) {
      if (saved?.preset !== undefined) setPreset(saved.preset);
      if (Array.isArray(saved?.inventory)) setInventory(saved.inventory);
      if (Array.isArray(saved?.shortlist)) setShortlist(saved.shortlist);
      setQuoteChecks(Array.isArray(saved?.quoteChecks) ? saved.quoteChecks : []);
      if (typeof saved?.drivingMiles === 'number') setDrivingMiles(saved.drivingMiles);
      setFromText(fromQ);
      setToText(toQ);
      setFromPlace(null);
      setToPlace(null);
      setStep('route');
      prefillTextRef.current = { from: fromQ, to: toQ };
      // Confirm an unambiguous prefill (state, "City, ST") so Continue works at once.
      const abort = new AbortController();
      prefillAbort.current?.abort();
      prefillAbort.current = abort;
      const confirmPrefill = async (text: string, which: 'from' | 'to') => {
        try {
          const inspected = await inspectPrefillPlace(text, fetch, abort.signal);
          if (abort.signal.aborted) return;
          // Skip if the visitor already changed the field.
          if (prefillTextRef.current[which] !== text) return;
          if (which === 'from') setFromInspect(inspected);
          else setToInspect(inspected);
          if (inspected.status !== 'confirmed') return;
          const place = inspected.place;
          if (which === 'from') {
            setFromPlace(place);
            setFromText(place.label);
          } else {
            setToPlace(place);
            setToText(place.label);
          }
        } catch {
          // Leave the text for the visitor to confirm from the dropdown.
        }
      };
      if (fromQ) void confirmPrefill(fromQ, 'from');
      if (toQ) void confirmPrefill(toQ, 'to');
    } else {
      applySavedPlan(saved);
    }
    loadedCopyIdRef.current = readTabCopyId();
    setHydrated(true);

    if (typeof window !== 'undefined' && window.location.hash === `#${MY_MOVE_PLAN_SECTION_ID}`) {
      window.requestAnimationFrame(() => {
        document
          .getElementById(MY_MOVE_PLAN_SECTION_ID)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, [applySavedPlan, ignoreRouteQuery, initialFrom, initialTo]);

  // Re-apply plan when returning from the full calculator (SPA or bfcache)
  useEffect(() => {
    const rehydrate = () => {
      const params = new URLSearchParams(window.location.search);
      if (!ignoreRouteQuery && (params.get('from') || params.get('to'))) return;
      const shown = planShownOnReturn(screenRef.current, loadedCopyIdRef.current);
      adoptShownPlan(shown);
      if (shown === 'clear' || shown === 'keep') return;
      if (window.location.hash === `#${MY_MOVE_PLAN_SECTION_ID}`) {
        document
          .getElementById(MY_MOVE_PLAN_SECTION_ID)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    window.addEventListener('pageshow', rehydrate);
    window.addEventListener('focus', rehydrate);
    return () => {
      window.removeEventListener('pageshow', rehydrate);
      window.removeEventListener('focus', rehydrate);
    };
  }, [adoptShownPlan, ignoreRouteQuery]);

  const planSnapshot: MyMovePlanState = useMemo(
    () => ({
      step,
      fromPlace,
      toPlace,
      drivingMiles,
      shortlist,
      preset,
      inventory,
      quoteChecks,
      updatedAt: new Date().toISOString(),
    }),
    [step, fromPlace, toPlace, drivingMiles, shortlist, preset, inventory, quoteChecks]
  );
  screenRef.current = planSnapshot;

  useEffect(() => {
    const onViewer = () => {
      adoptShownPlan(planShownOnReturn(screenRef.current, loadedCopyIdRef.current));
    };
    window.addEventListener(MOVE_VIEWER_EVENT, onViewer);
    return () => window.removeEventListener(MOVE_VIEWER_EVENT, onViewer);
  }, [adoptShownPlan]);

  useEffect(() => {
    if (!hydrated) return;
    if (skipPersistRef.current || epochRef.current !== readAccountEpoch()) {
      skipPersistRef.current = false;
      epochRef.current = readAccountEpoch();
      return;
    }
    // A route query clears the confirmed place until prefill returns.
    // Do not write that empty place over a plan that is already saved.
    if (!fromPlace && step === 'route') return;
    const hasWork =
      Boolean(fromPlace) ||
      planSnapshot.inventory.length > 0 ||
      planSnapshot.shortlist.length > 0 ||
      (planSnapshot.quoteChecks?.length ?? 0) > 0;
    if (!hasWork) {
      const expectedCopyId = loadedCopyIdRef.current;
      const saved = saveMyMovePlan(planSnapshot, {
        owner: loadMyMovePlan()?.planOwner ?? null,
        expectedCopyId,
      });
      if (!saved) resyncRefusedScreen();
      else loadedCopyIdRef.current = readTabCopyId();
      return;
    }
    try {
      saveShownPlan(planSnapshot);
    } catch {
      // library write is best-effort
    }
  }, [planSnapshot, hydrated, fromPlace, step, resyncRefusedScreen, saveShownPlan]);

  useEffect(() => {
    onStepChange?.(step);
  }, [step, onStepChange]);

  const routeQuery = homeRouteQuery(fromPlace, toPlace);

  useEffect(() => {
    if (!routeQuery) {
      setRoute(null);
      return;
    }

    const epochAtFetch = readAccountEpoch();
    const timer = window.setTimeout(() => {
      routeAbort.current?.abort();
      const abort = new AbortController();
      routeAbort.current = abort;
      setRouteLoading(true);

      void fetch(`/api/home-route?${routeQuery}`, {
        signal: abort.signal,
        headers: { Accept: 'application/json' },
      })
        .then(async (res) => {
          const data = (await res.json()) as RouteResponse;
          if (!res.ok) throw new Error(data.error || 'Could not resolve route');
          if (abort.signal.aborted || readAccountEpoch() !== epochAtFetch) return;
          setRoute(data);
          if (typeof data.drivingMiles === 'number') {
            setDrivingMiles(data.drivingMiles);
          }
        })
        .catch((err: Error) => {
          if (err.name === 'AbortError') return;
          setRoute(null);
        })
        .finally(() => setRouteLoading(false));
    }, 280);

    return () => window.clearTimeout(timer);
  }, [routeQuery]);

  useEffect(() => {
    setCarrierPage(0);
    setBrokerPage(0);
  }, [routeQuery]);

  useEffect(() => {
    if (fromPlace || fromText.trim().length < 2) {
      if (!fromText.trim()) setFromInspect(null);
      return;
    }
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      void inspectPrefillPlace(fromText, fetch, abort.signal)
        .then((inspected) => {
          if (!abort.signal.aborted) setFromInspect(inspected);
        })
        .catch(() => {
          if (!abort.signal.aborted) setFromInspect({ status: 'unmatched', query: fromText.trim() });
        });
    }, 280);
    return () => {
      abort.abort();
      window.clearTimeout(timer);
    };
  }, [fromText, fromPlace]);

  useEffect(() => {
    if (toPlace || toText.trim().length < 2) {
      if (!toText.trim()) setToInspect(null);
      return;
    }
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      void inspectPrefillPlace(toText, fetch, abort.signal)
        .then((inspected) => {
          if (!abort.signal.aborted) setToInspect(inspected);
        })
        .catch(() => {
          if (!abort.signal.aborted) setToInspect({ status: 'unmatched', query: toText.trim() });
        });
    }, 280);
    return () => {
      abort.abort();
      window.clearTimeout(timer);
    };
  }, [toText, toPlace]);

  const movers = route?.topMovers?.length
    ? route.topMovers
    : shortlist.length
      ? shortlist.filter((mover) => mover.shortlistRole !== 'broker')
      : fallbackMovers;
  const brokerMovers = route?.brokerMovers ?? [];
  const restoredPlan = Boolean(
    fromPlace || toPlace || fromText.trim() || toText.trim() || shortlist.length
  );
  const areaState = shortlistAreaState({
    moverCount: movers.length,
    routeLoading,
    restored: restoredPlan,
    routeResolved: Boolean(route),
  });
  const interstatePlan = Boolean(
    fromPlace && toPlace && fromPlace.stateCode !== toPlace.stateCode
  );
  const stateOnlyPickup = Boolean(fromPlace && !String(fromPlace.city || '').trim());
  const readiness = computeMoveReadiness(planSnapshot);
  const activePhase = stepToPhase(step);
  const barPct = phaseProgress(step);
  const totals = planInventoryTotals(inventory);
  const weight = estimateWeight(totals.totalVolume);
  const truck = getMoveRecommendation(totals.totalVolume);

  const toggleMover = (m: HomeRouteMover) => {
    setShortlist((prev) => {
      const exists = prev.some((x) => x.slug === m.slug);
      if (exists) return prev.filter((x) => x.slug !== m.slug);
      if (prev.length >= 3) {
        toast.message('Shortlist is full', {
          description: 'Pick up to 3 movers for comparable estimates.',
        });
        return prev;
      }
      return [...prev, m];
    });
  };

  const confirmPlaceHit = async (hit: PlaceSearchHit, which: 'from' | 'to') => {
    const params = new URLSearchParams({ city: hit.city, state: hit.stateCode });
    const res = await fetch(`/api/place-resolve?${params}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return;
    const data = (await res.json()) as ConfirmedPlace & { label: string };
    const place: ConfirmedPlace = {
      kind: 'city',
      label: data.label,
      city: data.city,
      stateCode: data.stateCode,
      stateSlug: data.stateSlug,
      zip: data.zip,
      moversHref: data.moversHref,
      countySlug: data.countySlug,
      countyName: data.countyName,
    };
    if (which === 'from') {
      setFromPlace(place);
      setFromText(place.label);
      setFromInspect({ status: 'confirmed', place });
    } else {
      setToPlace(place);
      setToText(place.label);
      setToInspect({ status: 'confirmed', place });
    }
  };

  const applyPreset = (id: MovePresetId) => {
    setPreset(id);
    if (id === 'custom' || id === 'scratch') {
      setInventory([]);
      return;
    }
    setInventory(createPlanInventoryFromPreset(id));
  };

  const updateQty = (id: string, qty: number) => {
    setInventory((prev) =>
      prev
        .map((item) =>
          item.id === id ? { ...item, quantity: Math.max(0, qty) } : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const goToShortlist = () => {
    if (!fromPlace) {
      toast.error('Confirm where you are moving from');
      return;
    }
    setStep('shortlist');
  };

  const goToInventory = () => setStep('inventory');

  const goToReport = () => {
    if (totals.totalVolume <= 0) {
      toast.error('Pick a home size to load inventory first');
      return;
    }
    setStep('report');
  };

  /** Clickable Plan / Build (and Book when inventory is ready). */
  const goToPhase = (phaseId: 'plan' | 'build' | 'book') => {
    if (phaseId === 'plan') {
      setStep('route');
      return;
    }
    if (phaseId === 'build') {
      if (!fromPlace) {
        toast.message('Lock your route first', {
          description: 'Confirm where you are moving from to build your shortlist.',
        });
        setStep('route');
        return;
      }
      // Prefer inventory if already started; otherwise shortlist
      if (inventory.length > 0 || preset) {
        setStep('inventory');
      } else {
        setStep('shortlist');
      }
      return;
    }
    // book
    if (totals.totalVolume <= 0) {
      toast.message('Build your inventory first', {
        description: 'Pick a home size so movers quote the same load.',
      });
      if (fromPlace) setStep(inventory.length || preset ? 'inventory' : 'shortlist');
      return;
    }
    setStep('report');
  };

  const copyPlan = async () => {
    const text = buildFullPlanClipboard({
      from: fromPlace,
      to: toPlace,
      drivingMiles,
      inventory,
      estimatedWeight: weight,
      shortlist,
      truckLabel: truck.truck,
    });
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Move plan copied');
    } catch {
      toast.error('Could not copy — try again');
    }
  };

  const persistPlan = useCallback(() => {
    if (skipPersistRef.current || epochRef.current !== readAccountEpoch()) return;
    saveShownPlan(planSnapshot);
  }, [planSnapshot, saveShownPlan]);

  const persistPlanAndReturnPath = useCallback(() => {
    persistPlan();
    storeCompanyReturnPath(returnPath);
  }, [persistPlan, returnPath]);

  const openFullCalculator = useCallback(() => {
    if (skipPersistRef.current || epochRef.current !== readAccountEpoch()) return;
    if (!saveShownPlan(planSnapshot)) return;
    const loadFromShare = useCalculatorStore.getState().loadFromShare;
    seedCalculatorFromPlan({ loadFromShare });
    window.location.href = CALCULATOR_FROM_PLAN_HREF;
  }, [planSnapshot, saveShownPlan]);

  const profileHref = useCallback((slug: string) => buildCompanyProfileHref(slug), []);

  const openEstimateMailto = useCallback(
    (mover: HomeRouteMover, planOverride?: MyMovePlanState | null) => {
      const plan = planOverride ?? loadMyMovePlan();
      const from = plan?.fromPlace ?? fromPlace;
      const to = plan?.toPlace ?? toPlace;
      const miles = plan?.drivingMiles ?? drivingMiles;
      const items = plan?.inventory?.length ? plan.inventory : inventory;
      const estWeight = estimateWeight(planInventoryTotals(items).totalVolume);

      const { mailto } = buildOutreachEmail({
        from,
        to,
        drivingMiles: miles,
        inventory: items,
        estimatedWeight: estWeight,
        mover,
      });
      try {
        // Prefer assigning location for broader mobile client support
        window.location.href = mailto;
        toast.success(`Opening email draft for ${mover.name}`, {
          description: 'Review and send from your mail app. Add your name and phone before sending.',
        });
      } catch {
        toast.error('Could not open your email app — use Copy email template instead.');
      }
    },
    [fromPlace, toPlace, drivingMiles, inventory]
  );

  const copyOutreach = async (mover: HomeRouteMover) => {
    const { body } = buildOutreachEmail({
      from: fromPlace,
      to: toPlace,
      drivingMiles,
      inventory,
      estimatedWeight: weight,
      mover,
    });
    try {
      await navigator.clipboard.writeText(body);
      toast.success(`Email template for ${mover.name} copied`);
    } catch {
      toast.error('Could not copy — try again');
    }
  };

  const handleEmailOutreach = useCallback(
    (mover: HomeRouteMover) => {
      persistPlan();

      if (saveMyMove.loading) {
        toast.message('Preparing sign-in…', {
          description: 'Try again in a moment.',
        });
        stashPendingWizardOutreach({
          companySlug: mover.slug,
          companyName: mover.name,
        });
        return;
      }

      if (!saveMyMove.user) {
        stashPendingWizardOutreach({
          companySlug: mover.slug,
          companyName: mover.name,
        });
        stashPendingSaveAction({
          type: 'mover',
          payload: {
            companySlug: mover.slug,
            companyName: mover.name,
            sendEmail: true,
          },
        });
        setEmailPendingSlug(mover.slug);
        saveMyMove.openSaveModal({
          redirectPath: returnPath,
          context: 'mover',
        });
        toast.message('Sign in to send estimate requests', {
          description: 'Your plan is saved — we’ll open a ready-to-send draft after you sign in.',
        });
        return;
      }

      setEmailPendingSlug(null);
      openEstimateMailto(mover);
    },
    [persistPlan, saveMyMove, openEstimateMailto, returnPath]
  );

  const sendMoveReportEmail = useCallback(async (): Promise<boolean> => {
    // Prefer session snapshot so post-auth races still send the documented plan
    let sessionPlan: MyMovePlanState | null = null;
    try {
      sessionPlan = loadMyMovePlan();
    } catch {
      sessionPlan = null;
    }

    const items =
      sessionPlan?.inventory?.length && Array.isArray(sessionPlan.inventory)
        ? sessionPlan.inventory
        : Array.isArray(inventory)
          ? inventory
          : [];
    const movers =
      sessionPlan?.shortlist?.length && Array.isArray(sessionPlan.shortlist)
        ? sessionPlan.shortlist.filter(Boolean)
        : Array.isArray(shortlist)
          ? shortlist.filter(Boolean)
          : [];
    const from = sessionPlan?.fromPlace ?? fromPlace;
    const to = sessionPlan?.toPlace ?? toPlace;
    const miles =
      typeof sessionPlan?.drivingMiles === 'number'
        ? sessionPlan.drivingMiles
        : drivingMiles;
    const movePreset = sessionPlan?.preset ?? preset;
    const planForName: MyMovePlanState = {
      step: 'report',
      fromPlace: from,
      toPlace: to,
      drivingMiles: miles,
      shortlist: movers,
      preset: movePreset,
      inventory: items,
      quoteChecks: sessionPlan?.quoteChecks ?? quoteChecks,
      updatedAt: new Date().toISOString(),
    };

    const { totalVolume } = planInventoryTotals(items);
    if (items.length === 0 || totalVolume <= 0) {
      toast.error('Add inventory before emailing your report');
      return false;
    }

    setEmailSending(true);
    try {
      let planName = 'My Move Report';
      try {
        planName = buildPlanName(planForName);
      } catch {
        planName = 'My Move Report';
      }

      const payload = {
        inventory: items.map((item) => ({
          id: item.id,
          name: item.name,
          volume: item.volume,
          quantity: item.quantity,
          room: item.room,
        })),
        name: planName,
        movePreset,
        isMovePlan: true,
        routeFrom: from?.label ?? null,
        routeTo: to?.label ?? null,
        drivingMiles: miles,
        shortlistNames: movers
          .map((m) => m?.name)
          .filter((n): n is string => typeof n === 'string' && n.trim().length > 0),
        shortlistSlugs: movers
          .map((m) => m?.slug)
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0),
      };

      const res = await fetch('/api/save-my-move/email-inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        email?: string;
        success?: boolean;
      };

      if (!res.ok) {
        toast.error(data.error ?? 'Could not send your report email');
        return false;
      }

      const deliveredTo = data.email ?? saveMyMove.user?.email ?? null;
      setEmailedTo(deliveredTo);
      setReportEmailed(true);
      setStep('report');
      toast.success('Move report sent', {
        description: deliveredTo ? `Delivered to ${deliveredTo}` : 'Check your inbox',
      });
      return true;
    } catch (err) {
      console.error('[my-move-plan] sendMoveReportEmail failed', err);
      toast.error('Network error while sending your report', {
        description: 'Your plan is still saved — try again in a moment.',
      });
      return false;
    } finally {
      setEmailSending(false);
    }
  }, [
    inventory,
    preset,
    fromPlace,
    toPlace,
    drivingMiles,
    shortlist,
    quoteChecks,
    saveMyMove.user?.email,
  ]);

  const handleEmailMeReport = useCallback(() => {
    try {
      persistPlan();
      setReportEmailed(false);
      setEmailedTo(null);

      const { totalVolume } = planInventoryTotals(inventory);
      if (!Array.isArray(inventory) || inventory.length === 0 || totalVolume <= 0) {
        toast.message('Build your inventory first', {
          description: 'We need a documented load to email your move report.',
        });
        setStep('inventory');
        return;
      }

      if (saveMyMove.loading) {
        toast.message('Preparing sign-in…');
        stashPendingEmailMoveReport();
        return;
      }

      if (!saveMyMove.user) {
        stashPendingEmailMoveReport();
        saveMyMove.openSaveModal({
          redirectPath: returnPath,
          context: 'dashboard',
        });
        toast.message('Sign in to email your report', {
          description: 'After you sign in, we’ll send the move report to your email.',
        });
        return;
      }

      void sendMoveReportEmail();
    } catch (err) {
      console.error('[my-move-plan] handleEmailMeReport failed', err);
      toast.error('Could not start emailing your report', {
        description: 'Please try again. Your plan is still on this device.',
      });
    }
  }, [persistPlan, inventory, saveMyMove, sendMoveReportEmail, returnPath]);

  // Allow a new post-auth flow after sign-out
  useEffect(() => {
    if (!saveMyMove.user) {
      outreachHandledRef.current = false;
      emailReportHandledRef.current = false;
      pendingEmailModalOpenedRef.current = false;
    }
  }, [saveMyMove.user]);

  // After magic-link / OAuth / password sign-in, email stashed move report
  useEffect(() => {
    if (!hydrated || saveMyMove.loading || !saveMyMove.user) return;
    if (emailReportHandledRef.current) return;
    if (!consumePendingEmailMoveReport()) return;

    emailReportHandledRef.current = true;
    const plan = loadMyMovePlan();
    if (plan) {
      applySavedPlan(plan);
      setStep(plan.step || 'report');
    } else {
      setStep('report');
    }

    window.setTimeout(() => {
      void sendMoveReportEmail();
    }, 400);
  }, [
    hydrated,
    saveMyMove.loading,
    saveMyMove.user,
    sendMoveReportEmail,
    applySavedPlan,
  ]);

  // Dashboard "Send report" → /my-move/plans/[id]?step=report&send=1
  useEffect(() => {
    if (!autoSendReport || !hydrated || autoSendHandledRef.current) return;
    if (saveMyMove.loading) return;

    autoSendHandledRef.current = true;
    setStep('report');

    if (!saveMyMove.user) {
      stashPendingEmailMoveReport();
      saveMyMove.openSaveModal({
        redirectPath: returnPath,
        context: 'dashboard',
      });
      toast.message('Sign in to email your report', {
        description: 'After you sign in, we’ll send the move report to your email.',
      });
      return;
    }

    window.setTimeout(() => {
      void sendMoveReportEmail();
    }, 400);
  }, [
    autoSendReport,
    hydrated,
    saveMyMove.loading,
    saveMyMove.user,
    saveMyMove,
    returnPath,
    sendMoveReportEmail,
  ]);

  // If the user clicked email while auth was still loading, open the sign-in
  // modal once the provider is ready (and they are still signed out).
  useEffect(() => {
    if (!hydrated || saveMyMove.loading || saveMyMove.user) return;
    if (pendingEmailModalOpenedRef.current) return;
    if (!peekPendingEmailMoveReport()) return;
    pendingEmailModalOpenedRef.current = true;
    saveMyMove.openSaveModal({
      redirectPath: returnPath,
      context: 'dashboard',
    });
  }, [hydrated, saveMyMove.loading, saveMyMove.user, saveMyMove]);

  // After magic-link / OAuth / password sign-in, complete a stashed per-mover outreach
  useEffect(() => {
    if (!hydrated || saveMyMove.loading || !saveMyMove.user) return;
    if (outreachHandledRef.current) return;

    const pending = consumePendingWizardOutreach();
    if (!pending) {
      setEmailPendingSlug(null);
      return;
    }

    outreachHandledRef.current = true;
    setEmailPendingSlug(null);

    const plan = loadMyMovePlan();
    const moverFromState =
      shortlist.find((m) => m.slug === pending.companySlug) ||
      plan?.shortlist.find((m) => m.slug === pending.companySlug);

    const mover: HomeRouteMover = moverFromState ?? {
      slug: pending.companySlug,
      name: pending.companyName,
      headquarters: '',
      overallRating: 0,
      reviewCount: 0,
      reputationScore: 0,
      isVerified: false,
      usdotNumber: '',
      mcNumber: '',
      shortDescription: '',
      services: [],
      coverageTier: 'national',
    };

    if (plan?.step) {
      setStep(plan.step);
    }

    window.setTimeout(() => {
      openEstimateMailto(mover, plan);
    }, 350);
  }, [hydrated, saveMyMove.loading, saveMyMove.user, shortlist, openEstimateMailto]);

  const openSave = useCallback(() => {
    persistPlan();
    saveMyMove.openSaveModal({
      redirectPath: '/my-move',
      context: 'dashboard',
    });
  }, [saveMyMove, persistPlan]);

  const removeMover = useCallback((slug: string) => {
    setShortlist((prev) => prev.filter((m) => m.slug !== slug));
    toast.message('Removed from shortlist');
  }, []);

  const signedInUser = saveMyMove.user;
  const phaseTheme = PHASE_SHELL[activePhase];
  const userHasPassword = Boolean(
    signedInUser &&
      (((signedInUser.user_metadata ?? {}) as Record<string, unknown>)[
        MY_MOVE_PASSWORD_ENABLED_KEY
      ] === true ||
        ((signedInUser.user_metadata ?? {}) as Record<string, unknown>)[
          PORTAL_PASSWORD_ENABLED_KEY
        ] === true)
  );
  const userDismissedPasswordPrompt = Boolean(
    signedInUser &&
      ((signedInUser.user_metadata ?? {}) as Record<string, unknown>)[
        MY_MOVE_PASSWORD_PROMPT_DISMISSED_KEY
      ] === true
  );
  const offerPasswordUpgrade =
    Boolean(signedInUser) && !userHasPassword && !userDismissedPasswordPrompt;

  return (
    <div id={MY_MOVE_PLAN_SECTION_ID} className="w-full scroll-mt-24">
      <div
        className={cn(
          'rounded-3xl border p-4 shadow-xl backdrop-blur-md sm:p-6 md:p-8 transition-colors duration-300',
          phaseTheme.shell
        )}
      >
        {/* Phase stepper */}
        <div className="mb-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden />
              <span>
                My Move Plan
                <span className="hidden sm:inline"> · no lead forms · independent</span>
              </span>
            </div>
          </div>

          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {phaseTheme.eyebrow}
          </p>

          <div className="flex items-center gap-1 sm:gap-2" role="list" aria-label="Plan phases">
            {PHASES.map((phase, idx) => {
              const active = phase.id === activePhase;
              const done =
                (phase.id === 'plan' && step !== 'route') ||
                (phase.id === 'build' && step === 'report') ||
                (phase.id === 'book' && step === 'report');
              const clickable =
                phase.id === 'plan' ||
                phase.id === 'build' ||
                (phase.id === 'book' && totals.totalVolume > 0);
              return (
                <div key={phase.id} className="flex flex-1 items-center gap-1 sm:gap-2" role="listitem">
                  <button
                    type="button"
                    disabled={!clickable && !active}
                    onClick={() => goToPhase(phase.id)}
                    aria-current={active ? 'step' : undefined}
                    className={cn(
                      'flex min-h-9 w-full flex-1 flex-col items-center justify-center rounded-2xl px-1 py-1.5 text-center text-xs font-semibold transition-colors sm:min-h-11 sm:text-sm',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                      clickable && !active && 'cursor-pointer hover:opacity-90',
                      active && activePhase === 'plan' && 'bg-sky-600 text-white shadow-sm',
                      active && activePhase === 'build' && 'bg-violet-600 text-white shadow-sm',
                      active && activePhase === 'book' && 'bg-[#FF5A1F] text-white shadow-sm',
                      done && !active && 'bg-foreground/10 text-foreground',
                      !active && !done && 'bg-muted/80 text-muted-foreground',
                      !clickable && !active && 'cursor-default opacity-70'
                    )}
                  >
                    <span className="inline-flex items-center gap-1">
                      {done && !active ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}
                      {phase.label}
                    </span>
                    <span
                      className={cn(
                        'hidden text-[10px] font-normal sm:block',
                        active ? 'text-white/80' : 'text-muted-foreground'
                      )}
                    >
                      {phase.hint}
                    </span>
                  </button>
                  {idx < PHASES.length - 1 ? (
                    <div className="hidden h-px w-3 bg-border sm:block" aria-hidden />
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="h-1.5 overflow-hidden rounded-full bg-muted/80">
            <div
              className={cn('h-full rounded-full transition-all duration-500 ease-out', phaseTheme.progress)}
              style={{ width: `${barPct}%` }}
            />
          </div>
        </div>

        {/* STEP: route (Plan) */}
        {step === 'route' ? (
          <div className="space-y-5">
            <div className="rounded-2xl border border-sky-100 bg-white/80 p-4 sm:p-5">
              <div className="mb-1 flex items-center gap-2 text-sky-700">
                <Route className="h-4 w-4" aria-hidden />
                <span className="text-xs font-semibold uppercase tracking-wide">Step 1 · Plan</span>
              </div>
              <h2 className="text-xl font-semibold tracking-tight text-[#0A2540] sm:text-2xl">
                Where are you moving?
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                Start with your pickup city or ZIP. Destination is optional. Move Trust Hub does not match or email movers.
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-4">
              <LocationPlaceInput
                id={fromId}
                label="Moving from"
                placeholder="City or From ZIP"
                value={fromText}
                onChange={(value) => {
                  setFromText(value);
                  setFromInspect(null);
                }}
                confirmed={fromPlace}
                onConfirm={setFromPlace}
                autoFocus
                describedBy={!fromPlace && fromText.trim() ? 'from-place-status' : undefined}
                invalid={!fromPlace && Boolean(fromText.trim())}
              />
              <div
                className="hidden h-14 w-12 shrink-0 items-center justify-center sm:flex sm:h-16"
                aria-hidden
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-100 text-sky-700">
                  <Navigation className="h-5 w-5" />
                </div>
              </div>
              <LocationPlaceInput
                id={toId}
                label="Moving to"
                placeholder="City or To ZIP (optional)"
                value={toText}
                onChange={(value) => {
                  setToText(value);
                  setToInspect(null);
                }}
                confirmed={toPlace}
                onConfirm={setToPlace}
                describedBy={!toPlace && toText.trim() ? 'to-place-status' : undefined}
                invalid={!toPlace && Boolean(toText.trim())}
              />
            </div>

            {fromPlace ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-200/80 bg-sky-50/80 px-3 py-2.5 text-sm">
                <Check className="h-4 w-4 text-sky-700" aria-hidden />
                <span className="font-semibold text-foreground">
                  {fromPlace.label}
                  {toPlace ? ` → ${toPlace.label}` : ''}
                </span>
                {drivingMiles ? (
                  <Badge variant="secondary" className="tabular-nums">
                    ~{drivingMiles.toLocaleString()} mi
                  </Badge>
                ) : routeLoading ? (
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Loader2 className="h-3 w-3 animate-spin" /> Calculating route…
                  </span>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Type a city (e.g. Boca Raton) or ZIP — confirm City, State when asked. You&apos;re
                almost ready to build your plan.
              </p>
            )}

            {!fromPlace && fromText.trim() ? (
              <div
                id="from-place-status"
                role="status"
                aria-live="polite"
                className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950"
              >
                <p>
                  Moving from still needs a city and state.
                  {fromInspect?.status === 'ambiguous'
                    ? ` “${fromText.trim()}” matches more than one place. Pick the city and state.`
                    : fromInspect?.status === 'unmatched'
                      ? ` “${fromText.trim()}” could not be matched. Add the state, or enter a ZIP.`
                      : ' Confirm City, State, or enter a ZIP.'}
                </p>
                {fromInspect?.status === 'ambiguous' ? (
                  <ul className="mt-2 flex flex-col gap-1.5">
                    {fromInspect.matches.map((hit) => (
                      <li key={`${hit.city}-${hit.stateCode}`}>
                        <button
                          type="button"
                          className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-left text-sm font-medium hover:border-sky-400"
                          onClick={() => void confirmPlaceHit(hit, 'from')}
                        >
                          {hit.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {!toPlace && toText.trim() ? (
              <div
                id="to-place-status"
                role="status"
                aria-live="polite"
                className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950"
              >
                <p>
                  Moving to still needs a city and state.
                  {toInspect?.status === 'ambiguous'
                    ? ` “${toText.trim()}” matches more than one place. Pick the city and state.`
                    : toInspect?.status === 'unmatched'
                      ? ` “${toText.trim()}” could not be matched. Add the state, or enter a ZIP.`
                      : ' Confirm City, State, or enter a ZIP. Destination is optional.'}
                </p>
                {toInspect?.status === 'ambiguous' ? (
                  <ul className="mt-2 flex flex-col gap-1.5">
                    {toInspect.matches.map((hit) => (
                      <li key={`${hit.city}-${hit.stateCode}`}>
                        <button
                          type="button"
                          className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-left text-sm font-medium hover:border-sky-400"
                          onClick={() => void confirmPlaceHit(hit, 'to')}
                        >
                          {hit.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            <Button
              type="button"
              size="lg"
              disabled={!fromPlace}
              onClick={goToShortlist}
              aria-describedby={!fromPlace ? 'continue-shortlist-reason' : undefined}
              className="h-14 w-full gap-2 rounded-2xl bg-sky-600 text-base font-semibold shadow-md hover:bg-sky-700 sm:h-16 sm:text-lg"
            >
              {routeLoading ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
              ) : (
                <Truck className="h-5 w-5" aria-hidden />
              )}
              Continue to shortlist
              <ArrowRight className="h-5 w-5" aria-hidden />
            </Button>
            {!fromPlace ? (
              <p id="continue-shortlist-reason" className="text-sm text-muted-foreground" role="status">
                {continueBlockedReason({
                  fromText,
                  toText,
                  fromPlace,
                  toPlace,
                  fromInspect,
                  toInspect,
                })}
              </p>
            ) : toText.trim() && !toPlace ? (
              <p id="continue-shortlist-reason" className="text-sm text-muted-foreground" role="status">
                Moving to still needs a city and state. Destination is optional, so you can continue
                after Moving from is confirmed.
              </p>
            ) : null}
          </div>
        ) : null}

        {/* STEP: shortlist (Build) */}
        {step === 'shortlist' ? (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 rounded-2xl border border-violet-100 bg-white/80 p-4">
              <div>
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-violet-700">
                  Step 2 · Build · Shortlist
                </div>
                <h2 className="text-xl font-semibold tracking-tight text-[#0A2540] sm:text-2xl">
                  Pick up to 3 movers
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Shortlist favorites for{' '}
                  <span className="font-medium text-foreground">
                    {route?.localAreaLabel || fromPlace?.label || 'your area'}
                  </span>
                  . Same inventory goes to each later — that&apos;s the fair comparison.
                </p>
              </div>
              <Badge
                className={cn(
                  'shrink-0 border-violet-200 bg-violet-100 text-violet-900 hover:bg-violet-100',
                  shortlist.length === 3 && 'border-primary/25 bg-primary/10 text-[#0A2540]'
                )}
              >
                {shortlist.length}/3
              </Badge>
            </div>

            <div className="space-y-2 rounded-2xl border border-violet-200/70 bg-violet-50/90 px-4 py-3 text-sm leading-relaxed text-foreground">
              <p>
                <strong className="font-semibold text-violet-900">Why shortlist three movers?</strong>{' '}
                Three estimates on the <em>same</em> inventory is how you compare fairly — not
                vague phone quotes on different load sizes.
              </p>
              <p className="text-violet-950/80">
                <strong className="font-semibold text-violet-900">Shared inventory next.</strong>{' '}
                After you pick movers, you&apos;ll document one load profile.{' '}
                <span data-shared-brief-sentence>{SHARED_BRIEF_SENTENCE}</span>
              </p>
            </div>

            <p className="text-xs text-muted-foreground" data-shortlist-order="not-a-ranking">
              {stateOnlyPickup
                ? interstatePlan
                  ? 'Carriers with confirmed FMCSA SAFER household-goods authority, pickup-state first, then national carriers, in name order. Brokers are listed separately. Order is not a ranking.'
                  : 'Pickup-state movers first, then national carriers, in name order. Order is not a ranking.'
                : interstatePlan
                  ? 'Closest to the pickup area first. Interstate routes list carriers with confirmed FMCSA SAFER household-goods authority. Brokers are listed separately. Order is not a ranking.'
                  : 'Closest to the pickup area first. Order is not a ranking.'}
            </p>

            {shortlist.length === 3 ? (
              <p className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-950" role="status">
                Shortlist is full. You can pick up to 3 movers. Unselect one to choose a different company.
              </p>
            ) : null}

            {route?.unconfirmedAuthorityCount ? (
              <p className="text-sm text-muted-foreground">
                {route.unconfirmedAuthorityCount}{' '}
                {route.unconfirmedAuthorityCount === 1 ? 'company is' : 'companies are'} left off
                this list because household-goods authority is not confirmed from a reviewed FMCSA SAFER lookup.
              </p>
            ) : null}

            {(() => {
              const listed = new Set([...movers, ...brokerMovers].map((mover) => mover.slug));
              const savedOffList = shortlist.filter((mover) => !listed.has(mover.slug));
              if (!savedOffList.length) return null;
              return (
                <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50/80 p-3">
                  <p className="text-sm font-medium text-amber-950">Saved on this plan</p>
                  <p className="text-xs text-amber-900">
                    These saved movers stay on this plan. Household-goods authority is not confirmed for them from a reviewed FMCSA SAFER lookup.
                  </p>
                  {savedOffList.map((mover) => (
                    <label
                      key={mover.slug}
                      className="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-200 bg-white p-3"
                    >
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4"
                        checked
                        onChange={() => toggleMover(mover)}
                      />
                      <span>
                        <span className="block font-semibold">{mover.name}</span>
                        <span className="block text-xs text-muted-foreground">{mover.headquarters}</span>
                        <span className="mt-1 block text-xs text-amber-950">
                          {mover.authorityNote ||
                            'Saved on this plan. Household-goods authority is not confirmed from a reviewed FMCSA SAFER lookup.'}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              );
            })()}

            {areaState === 'loading' ? (
              <p className="text-sm text-muted-foreground">Loading movers for this route…</p>
            ) : areaState === 'restored' ? (
              <p className="text-sm text-muted-foreground">
                Your saved route is restored. Listed movers appear when the pickup area resolves.
              </p>
            ) : movers.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {interstatePlan
                  ? `No confirmed household movers were found for ${fromPlace?.label || 'this pickup state'}. `
                  : `No movers were found for ${fromPlace?.label || 'this pickup state'}. `}
                {interstatePlan ? (
                  <>
                    Check{' '}
                    <a
                      href="https://safer.fmcsa.dot.gov/CompanySnapshot.aspx"
                      className="font-medium text-primary hover:underline"
                      target="_blank"
                      rel="noreferrer"
                    >
                      FMCSA SAFER
                    </a>
                    {' '}or{' '}
                    <Link href="/companies" className="font-medium text-primary hover:underline">
                      search companies
                    </Link>
                    .
                  </>
                ) : (
                  <>
                    <Link href="/companies" className="font-medium text-primary hover:underline">
                      Browse the directory
                    </Link>{' '}
                    or continue and add movers later.
                  </>
                )}
              </p>
            ) : (
              <div className="space-y-4">
                {interstatePlan && movers.length > 0 && movers.length < 3 ? (
                  <p className="text-sm text-muted-foreground">
                    Only {movers.length} confirmed household {movers.length === 1 ? 'mover' : 'movers'}{' '}
                    {movers.length === 1 ? 'is' : 'are'} listed for this route. Check{' '}
                    <a
                      href="https://safer.fmcsa.dot.gov/CompanySnapshot.aspx"
                      className="font-medium text-primary hover:underline"
                      target="_blank"
                      rel="noreferrer"
                    >
                      FMCSA SAFER
                    </a>
                    {' '}or{' '}
                    <Link href="/companies" className="font-medium text-primary hover:underline">
                      search companies
                    </Link>
                    .
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-muted-foreground" aria-live="polite">
                    Carriers {pageLabel(carrierPage, movers.length)}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setCarrierPage((page) => Math.max(0, page - 1))}
                      disabled={carrierPage <= 0}
                      aria-label="Previous carriers"
                    >
                      <ChevronLeft className="h-4 w-4" />
                      Previous
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setCarrierPage((page) =>
                          Math.min(Math.ceil(movers.length / SHORTLIST_PAGE_SIZE) - 1, page + 1)
                        )
                      }
                      disabled={(carrierPage + 1) * SHORTLIST_PAGE_SIZE >= movers.length}
                      aria-label="Next carriers"
                    >
                      Next
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {pageSlice(movers, carrierPage).map((m) => {
                    const selected = shortlist.some((s) => s.slug === m.slug);
                    const checkboxId = `shortlist-${m.slug}`;
                    return (
                      <div
                        key={m.slug}
                        data-shortlist-mover={m.slug}
                        data-coverage-tier={m.coverageTier ?? 'national'}
                        className={cn(
                          'rounded-2xl border p-3 text-left transition-all',
                          selected
                            ? 'border-violet-500 bg-violet-50 shadow-sm ring-1 ring-violet-200'
                            : 'border-border bg-card hover:border-violet-300'
                        )}
                      >
                        <label htmlFor={checkboxId} className="flex cursor-pointer">
                          <input
                            id={checkboxId}
                            type="checkbox"
                            className="mt-1 h-4 w-4 shrink-0"
                            checked={selected}
                            onChange={() => toggleMover(m)}
                          />
                          <span className="ml-3 min-w-0 flex-1">
                            <span className="block font-semibold tracking-tight leading-snug">
                              {m.name}
                            </span>
                            <Badge
                              variant="outline"
                              className="mt-1 border-violet-200 bg-background px-1.5 py-0 text-[10px] font-medium capitalize text-violet-800"
                            >
                              {m.authorityNote?.includes('broker authority')
                                ? 'Carrier / Broker'
                                : m.entityType || m.coverageTier || 'Carrier'}
                            </Badge>
                            <span className="mt-1 block text-xs text-muted-foreground">
                              {m.headquarters}
                            </span>
                            {m.authorityNote ? (
                              <span className="mt-1 block text-xs text-muted-foreground">
                                {m.authorityNote}
                              </span>
                            ) : null}
                            <span className="mt-2 flex items-center gap-2">
                              {hasReportedRating(m) ? (
                                <StarRating rating={m.overallRating} size="sm" />
                              ) : (
                                <span className="text-xs text-muted-foreground">Not reported</span>
                              )}
                              {hasReportedRating(m) ? (
                                <span className="text-xs text-muted-foreground">
                                  <EditorialReviewVolume count={m.reviewCount} linkToMethodology={false} />
                                </span>
                              ) : null}
                            </span>
                          </span>
                        </label>
                        {m.saferUrl ? (
                          <a
                            href={m.saferUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-2 inline-block text-xs font-medium text-primary hover:underline"
                          >
                            FMCSA SAFER
                          </a>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {brokerMovers.length > 0 ? (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Brokers</p>
                  <p className="text-xs text-muted-foreground">
                    These companies are brokers, not household-goods carriers. They are listed separately.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-muted-foreground" aria-live="polite">
                    Brokers {pageLabel(brokerPage, brokerMovers.length)}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setBrokerPage((page) => Math.max(0, page - 1))}
                      disabled={brokerPage <= 0}
                      aria-label="Previous brokers"
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setBrokerPage((page) =>
                          Math.min(Math.ceil(brokerMovers.length / SHORTLIST_PAGE_SIZE) - 1, page + 1)
                        )
                      }
                      disabled={(brokerPage + 1) * SHORTLIST_PAGE_SIZE >= brokerMovers.length}
                      aria-label="Next brokers"
                    >
                      Next
                    </Button>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {pageSlice(brokerMovers, brokerPage).map((m) => {
                    const selected = shortlist.some((s) => s.slug === m.slug);
                    const checkboxId = `shortlist-broker-${m.slug}`;
                    return (
                      <div
                        key={m.slug}
                        data-shortlist-broker={m.slug}
                        className={cn(
                          'rounded-2xl border p-3 text-left',
                          selected
                            ? 'border-violet-500 bg-violet-50 shadow-sm ring-1 ring-violet-200'
                            : 'border-border bg-card'
                        )}
                      >
                        <label htmlFor={checkboxId} className="flex cursor-pointer">
                          <input
                            id={checkboxId}
                            type="checkbox"
                            className="mt-1 h-4 w-4 shrink-0"
                            checked={selected}
                            onChange={() => toggleMover(m)}
                          />
                          <span className="ml-3 min-w-0 flex-1">
                            <span className="block font-semibold">{m.name}</span>
                            <Badge variant="outline" className="mt-1 text-[10px]">
                              Broker
                            </Badge>
                            <span className="mt-1 block text-xs text-muted-foreground">{m.headquarters}</span>
                            {m.authorityNote ? (
                              <span className="mt-1 block text-xs text-muted-foreground">{m.authorityNote}</span>
                            ) : null}
                            <span className="mt-2 block text-xs text-muted-foreground">
                              {hasReportedRating(m) ? `${m.overallRating.toFixed(1)}` : 'Not reported'}
                            </span>
                          </span>
                        </label>
                        {m.saferUrl ? (
                          <a
                            href={m.saferUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-2 inline-block text-xs font-medium text-primary hover:underline"
                          >
                            FMCSA SAFER
                          </a>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
              <Button type="button" variant="ghost" onClick={() => setStep('route')} className="gap-1">
                <ChevronLeft className="h-4 w-4" />
                Back to route
              </Button>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button type="button" variant="outline" onClick={goToInventory}>
                  Skip for now
                </Button>
                <Button
                  type="button"
                  onClick={goToInventory}
                  className="gap-2 bg-violet-600 hover:bg-violet-700"
                >
                  Continue to inventory
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {/* STEP: inventory (Build) */}
        {step === 'inventory' ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-violet-100 bg-white/80 p-4">
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-violet-700">
                Step 2 · Build · Inventory
              </div>
              <h2 className="text-xl font-semibold tracking-tight text-[#0A2540] sm:text-2xl">
                Document one shared load for all three movers
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Tap a home size to pre-load typical items, then refine quantities. Send this same
                inventory to every mover you contact yourself, so the estimates stay comparable.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {PRESET_OPTIONS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className={cn(
                    'flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl border-2 px-2 py-3 text-center transition-all',
                    'hover:border-violet-400 hover:bg-violet-50/80 active:scale-[0.98]',
                    preset === p.id
                      ? 'border-violet-600 bg-violet-100/80 shadow-sm'
                      : 'border-border/70 bg-card'
                  )}
                >
                  <span className="text-xl" aria-hidden>
                    {p.icon}
                  </span>
                  <span className="text-sm font-semibold">{p.label}</span>
                </button>
              ))}
            </div>

            {totals.totalVolume > 0 ? (
              <div className="rounded-2xl border border-violet-200/60 bg-gradient-to-br from-violet-50/80 via-white to-white p-4 shadow-sm">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Volume
                    </div>
                    <div className="text-2xl font-semibold tabular-nums">
                      {totals.totalVolume.toLocaleString()}
                      <span className="ml-1 text-sm font-normal text-muted-foreground">
                        cu ft
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Est. weight
                    </div>
                    <div className="text-2xl font-semibold tabular-nums">
                      {weight.toLocaleString()}
                      <span className="ml-1 text-sm font-normal text-muted-foreground">
                        lbs
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Equipment
                    </div>
                    <div className="text-sm font-semibold leading-snug">{truck.truck}</div>
                    <div className="text-xs text-muted-foreground">
                      {truck.movers} · {truck.duration}
                    </div>
                  </div>
                </div>
                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                    <span>Truck fill (illustrative)</span>
                    <span>{truck.gaugePercent}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-violet-500 transition-all duration-300"
                      style={{ width: `${truck.gaugePercent}%` }}
                    />
                  </div>
                </div>
              </div>
            ) : null}

            {inventory.length > 0 ? (
              <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border p-2 sm:max-h-64">
                {inventory.slice(0, 40).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted/50"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {item.name}
                      {item.room ? (
                        <span className="ml-1 text-xs text-muted-foreground">· {item.room}</span>
                      ) : null}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        className="flex h-7 w-7 items-center justify-center rounded-md border"
                        onClick={() => updateQty(item.id, item.quantity - 1)}
                        aria-label={`Decrease ${item.name}`}
                      >
                        −
                      </button>
                      <span className="w-6 text-center tabular-nums text-xs font-medium">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        className="flex h-7 w-7 items-center justify-center rounded-md border"
                        onClick={() => updateQty(item.id, item.quantity + 1)}
                        aria-label={`Increase ${item.name}`}
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
                {inventory.length > 40 ? (
                  <p className="px-2 py-1 text-xs text-muted-foreground">
                    +{inventory.length - 40} more items in your plan
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="rounded-xl border border-violet-200/60 bg-white/70 px-3 py-3 sm:flex sm:items-center sm:justify-between sm:gap-3">
              <p className="text-sm text-muted-foreground">
                Need room-by-room detail? Open the full calculator — then return to your report
                with the updated inventory.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2 w-full shrink-0 border-violet-300 sm:mt-0 sm:w-auto"
                onClick={openFullCalculator}
              >
                Open full calculator
              </Button>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setStep('shortlist')}
                className="gap-1"
              >
                <ChevronLeft className="h-4 w-4" />
                Back
              </Button>
              <Button
                type="button"
                disabled={totals.totalVolume <= 0}
                onClick={goToReport}
                className="gap-2 bg-violet-600 hover:bg-violet-700"
              >
                See my move report
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        ) : null}

        {/* STEP: report (Book · Report Ready) */}
        {step === 'report' ? (
          <ErrorBoundary
            fallbackTitle="Could not load your move report"
            onRetry={() => {
              setReportEmailed(false);
              setEmailedTo(null);
              setEmailSending(false);
              setStep('report');
            }}
          >
            <ReportReadyStep
              readiness={readiness}
              fromPlace={fromPlace}
              toPlace={toPlace}
              drivingMiles={drivingMiles}
              inventory={inventory}
              totalVolume={totals.totalVolume}
              totalItems={totals.totalItems}
              weight={weight}
              truck={truck}
              shortlist={shortlist}
              signedIn={Boolean(signedInUser)}
              userEmail={signedInUser?.email ?? null}
              emailPendingSlug={emailPendingSlug}
              offerPasswordUpgrade={offerPasswordUpgrade}
              authLoading={saveMyMove.loading}
              emailSending={emailSending}
              reportEmailed={reportEmailed}
              emailedTo={emailedTo}
              profileHref={profileHref}
              profileReturnPath={returnPath}
              onEmailMeReport={handleEmailMeReport}
              onEmailMover={handleEmailOutreach}
              onCopyTemplate={(m) => void copyOutreach(m)}
              onCopyPlan={() => void copyPlan()}
              onSaveMyMove={openSave}
              onEditInventory={() => setStep('inventory')}
              onEditShortlist={() => setStep('shortlist')}
              onRemoveMover={removeMover}
              onPersistPlan={persistPlanAndReturnPath}
              onOpenFullCalculator={openFullCalculator}
              onResetEmailConfirmation={() => {
                setReportEmailed(false);
                setEmailedTo(null);
              }}
            />
          </ErrorBoundary>
        ) : null}
      </div>

      {/* Below wizard: quick links when still on route */}
      {step === 'route' && fromPlace && movers.length > 0 ? (
        <div className="mt-8">
          <div className="mb-3 flex items-end justify-between gap-2">
            <h2 className="text-lg font-semibold tracking-tight sm:text-xl">
              Preview movers near{' '}
              <span className="text-primary">
                {route?.localAreaLabel || fromPlace.label}
              </span>
            </h2>
            <button
              type="button"
              onClick={goToShortlist}
              className="text-sm font-medium text-primary hover:underline"
            >
              Build full plan →
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {movers
              .filter((m) => m.shortlistRole !== 'broker')
              .slice(0, 4)
              .map((m) => (
              <Link
                key={m.slug}
                href={profileHref(m.slug)}
                onClick={() => persistPlanAndReturnPath()}
                data-preview-mover={m.slug}
                className="group rounded-2xl border bg-card p-4 shadow-sm transition-all hover:border-primary/40 hover:shadow-md"
              >
                <div className="mb-1 font-semibold group-hover:text-primary">{m.name}</div>
                <div className="text-xs text-muted-foreground">{m.headquarters}</div>
                <div className="mt-2 flex items-center gap-2">
                  {hasReportedRating(m) ? (
                    <>
                      <StarRating rating={m.overallRating} size="sm" />
                      <span className="text-xs text-muted-foreground">
                        <EditorialReviewVolume count={m.reviewCount} />
                      </span>
                    </>
                  ) : (
                    <span className="text-xs text-muted-foreground">Not reported</span>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
