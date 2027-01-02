import { Suspense } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { buildResourceMetadata } from '@/lib/seo/resource-metadata';
import { MyMoveDashboard } from '@/components/save-my-move/my-move-dashboard';
import { AuthErrorToast } from '@/components/save-my-move/auth-error-toast';
import { HandoffStatusBanner } from '@/components/save-my-move/handoff-status-banner';
import { myMoveLandingPath } from '@/lib/save-my-move/one-click-arrival';
import { getMyMovePasswordStatus } from '@/lib/save-my-move/password';
import { getMoveAccountActivity, getMyMoveDashboardData } from '@/actions/save-my-move';
import { presentMoveAccountActivity, type MoveAccountCounts } from '@/lib/save-my-move/account-activity';
import { AccountActivitySummary } from '@/components/save-my-move/account-activity-summary';
import {
  ResearchNextSteps,
  type ResearchNextLink,
} from '@/components/research/research-next-steps';
import { ConnectedMoveWorkspace } from '@/components/my-move-plan/connected-workspace';
import { ReturnToMyTrustHub } from '@/components/save-my-move/return-to-my-trusthub';
import { centralReturnRuntime, myMovePathWithReturn, safeCentralReturn } from '@/lib/save-my-move/central-return';
import { moveAskOneClickEnabled } from '@/lib/save-my-move/specialist-identity-handoff';
import { productionLinkingStatus } from '@/lib/save-my-move/specialist-identity-production';
import { readSilentEntrySession } from '@/lib/save-my-move/silent-entry-session';
import {
  SILENT_ENTRY_ATTEMPT_COOKIE,
  SILENT_ENTRY_ROUTE,
  resolveSilentEntry,
  silentEntryEnabled,
  silentEntryRequestIsPrefetch,
} from '@/lib/save-my-move/silent-entry';

const MY_MOVE_RESEARCH: ResearchNextLink[] = [
  {
    href: '/tools/move-quote-check',
    label: 'Move Quote Check',
    description: 'Review estimate terms before you sign or pay a deposit.',
    icon: 'verify',
  },
  {
    href: '/tools/move-quote-check/compare',
    label: 'Compare two estimates',
    description: 'Normalize volume, type, packing, and deposits — not just sticker price.',
    icon: 'compare',
  },
  {
    href: '/moving-calculator',
    label: 'Update inventory in the Moving Calculator',
    description: 'Refresh cubic feet and weight for comparable estimates.',
    icon: 'calculator',
  },
  {
    href: '/companies',
    label: 'Research more movers',
    description: 'Independent FMCSA-oriented directory — no lead fees.',
    icon: 'directory',
  },
  {
    href: '/verify-dot',
    label: 'Verify USDOT numbers on your shortlist',
    description: 'Authority context before deposits.',
    icon: 'verify',
  },
  {
    href: '/compare',
    label: 'Open the Compare tool',
    description: 'Side-by-side licensing, complaints, and attributed reviews.',
    icon: 'compare',
  },
  {
    href: '/local-movers',
    label: 'County local mover guides',
    description: 'Local vs Regional honesty rules by market.',
    icon: 'local',
  },
];

export const metadata = {
  ...buildResourceMetadata(
    '/my-move',
    'My Move — Move HQ Dashboard',
    'Your Move HQ — saved inventories, mover shortlists, comparisons, and move readiness in one independent dashboard.'
  ),
  robots: { index: false, follow: false },
};

type PageProps = {
  searchParams: Promise<{
    demo?: string | string[];
    from?: string | string[];
    to?: string | string[];
    mth_return?: string | string[];
  }>;
};

function firstQuery(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function MyMovePage({ searchParams }: PageProps) {
  const params = await searchParams;
  const demo = firstQuery(params.demo) === '1';
  const planFrom = (firstQuery(params.from) ?? '').trim().slice(0, 80);
  const planTo = (firstQuery(params.to) ?? '').trim().slice(0, 80);
  const runtime = centralReturnRuntime();
  const centralReturn = safeCentralReturn(firstQuery(params.mth_return), runtime);

  const prefetch = silentEntryRequestIsPrefetch(await headers());
  let user: { id: string; email?: string | null; app_metadata?: unknown } | null = null;
  if (!prefetch) {
    const session = await readSilentEntrySession();
    if (session.state !== 'verified') {
      const jar = await cookies();
      const decision = resolveSilentEntry({
        session: session.state,
        silentEnabled: silentEntryEnabled(process.env),
        sessionCheckReady: moveAskOneClickEnabled(process.env) && productionLinkingStatus(process.env).ok,
        attemptCookie: jar.get(SILENT_ENTRY_ATTEMPT_COOKIE)?.value ?? null,
        preserveGuest: demo,
      });
      if (decision.action !== 'render') {
        redirect(SILENT_ENTRY_ROUTE);
      }
    } else {
      user = session.user;
    }
  }
  let initialData = null;
  let passwordEnabled = false;
  let accountActivity: MoveAccountCounts | null = null;

  if (user && !demo) {
    const pw = await getMyMovePasswordStatus();
    const landing = myMoveLandingPath({
      appMetadata: user.app_metadata,
      shouldOfferCreatePassword: pw?.shouldOfferCreatePassword === true,
      nextPath: myMovePathWithReturn(centralReturn, runtime),
    });
    if (landing.startsWith('/my-move/create-password')) {
      redirect(landing);
    }
    passwordEnabled = pw?.passwordEnabled ?? false;

    // Soft-fail: empty arrays are success; never leave signed-in users without a shell
    try {
      [initialData, accountActivity] = await Promise.all([
        getMyMoveDashboardData(),
        getMoveAccountActivity(),
      ]);
    } catch (err) {
      console.error('[my-move page] getMyMoveDashboardData', err);
      initialData = null;
      accountActivity = null;
    }
    if (!initialData) {
      initialData = {
        user: { id: user.id, email: user.email ?? '' },
        profile: null,
        inventories: [],
        movers: [],
        comparisons: [],
        companyNames: {},
        companySummaries: {},
        cloudSyncWarning: 'Cloud plans unavailable. Tools on this device still work.',
      };
    }
  }

  return (
    <div className="container mx-auto px-4 py-8 md:py-12 max-w-6xl">
      <ReturnToMyTrustHub href={centralReturn} runtime={runtime} />
      <Suspense fallback={null}>
        <HandoffStatusBanner />
      </Suspense>
      <header className="mb-6 md:mb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary mb-2">
          Move HQ
        </p>
        <h1 className="text-3xl md:text-4xl font-bold tracking-tight">My Move</h1>
        <p className="mt-2 text-muted-foreground leading-relaxed max-w-2xl">
          {process.env.NEXT_PUBLIC_MOVE_PARENT_SAVE_ENABLED === '1' && !(process.env.NEXT_PUBLIC_MOVE_PARENT_SAVE_CANARY_SLUGS ?? '').trim()
            ? 'Your Move workspace — plans, inventories, reports, and comparisons. Your account is My TrustHub, one sign-in across every TrustHub site. Every tool here works without signing in.'
            : user
              ? 'Your independent command center — inventories, shortlists, and comparisons. Every tool on Move Trust Hub still works without signing in.'
              : 'Your independent command center — inventories, shortlists, and comparisons stay on this device. Every tool on Move Trust Hub still works without signing in.'}
        </p>
      </header>
      <section className="mb-8" aria-label="Move plan" data-move-from={planFrom} data-move-to={planTo}>
        <ConnectedMoveWorkspace initialFrom={planFrom} initialTo={planTo} />
      </section>
      <Suspense fallback={null}>
        <AuthErrorToast />
      </Suspense>
      {user && !demo ? <AccountActivitySummary metrics={presentMoveAccountActivity(accountActivity)} /> : null}
      <MyMoveDashboard
        initialData={initialData}
        demo={demo}
        passwordEnabled={passwordEnabled}
      />
      <ResearchNextSteps
        className="mt-10"
        title="Continue research from My Move"
        subtitle="Your workspace stays connected to independent tools — no paid placements."
        links={MY_MOVE_RESEARCH}
      />
    </div>
  );
}
