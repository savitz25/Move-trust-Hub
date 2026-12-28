import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AskPlacePrompt } from '@/components/ask/ask-place-prompt';
import { AskMoveResultView, type AskLocalityContext } from '@/components/ask-move-result';
import { AskClarificationBeacon } from '@/components/analytics/ask-clarification-beacon';
import { SearchAnalytics } from '@/components/specialist-search/SearchAnalytics';
import { SpecialistSearchShell } from '@/components/specialist-search/SpecialistSearchShell';
import { classifyAskLocality, rewriteAskZipQuery, type AskLocality } from '@/lib/geo/ask-locality';
import { lookupUsZip } from '@/lib/geo/lookup-us-zip';
import { executeMoveRequest } from '@/lib/move-ask/execute';
import { pickCompanyProfileHref, routeConsumerIntent } from '@/lib/search/consumer-intent';
import { searchResultCountBucket } from '@/lib/specialist-search/analytics';
import Link from 'next/link';
import { hasAnySearchParam } from '@/lib/seo/search-params';
import { SITE_URL } from '@/lib/seo/site-metadata';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const params = await searchParams;
  const q = typeof params.q === 'string' ? params.q.trim() : '';
  return {
    title: q ? `Research: ${q.slice(0, 80)}` : 'Research movers',
    description: 'Source-backed moving-company research across FMCSA and supported state records.',
    alternates: { canonical: `${SITE_URL}/ask` },
    robots: hasAnySearchParam(params)
      ? { index: false, follow: true }
      : { index: true, follow: true },
  };
}

function localityContext(found: AskLocality, zipNote: string | null): AskLocalityContext | null {
  if (found.kind !== 'place') return null;
  return {
    city: found.hit.city,
    stateCode: found.hit.stateCode,
    stateName: found.hit.stateName,
    label: found.hit.label,
    countyHref: found.countyHref,
    countyLabel: found.countyLabel,
    assumed: found.assumed,
    also: found.also,
    nameSearchHref: found.nameSearchHref,
    nameSearchLabel: found.nameSearchLabel,
    zipNote,
  };
}

export default async function AskPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; role?: string; state?: string; authority?: string; company?: string; research?: string; consent?: string }> }) {
  const params = await searchParams;
  const baseQuery = typeof params.q === 'string' ? params.q : '';
  const intent = routeConsumerIntent(baseQuery);
  if (intent?.kind === 'company') {
    let profile: string | null = null;
    try {
      const looked = await executeMoveRequest({ q: intent.companyName });
      profile = pickCompanyProfileHref(intent.companyName, looked.results);
    } catch (error) {
      const digest = typeof error === 'object' && error && 'digest' in error ? String((error as { digest?: unknown }).digest) : '';
      if (digest.startsWith('NEXT_REDIRECT')) throw error;
      profile = null;
    }
    redirect(profile ?? intent.verifyHref);
  }
  if (intent) redirect(intent.href);

  const classified = baseQuery ? classifyAskLocality(baseQuery) : { kind: 'none' as const };
  let executeQuery = baseQuery;
  let zipNote: string | null = null;
  let unresolvedZip = false;
  if (classified.kind === 'zip') {
    try {
      const place = await lookupUsZip(classified.zip);
      if (place?.city && place.stateCode) {
        executeQuery = rewriteAskZipQuery(baseQuery, classified.zip, place.city, place.stateCode);
        zipNote = `${classified.zip} is in ${place.city}, ${place.stateCode}. Showing recorded headquarters there.`;
      } else unresolvedZip = true;
    } catch {
      unresolvedZip = true;
    }
  }
  const hold = classified.kind === 'near_me' || classified.kind === 'choose' || unresolvedZip;
  const result = params.q !== undefined && !hold ? await executeMoveRequest({ ...params, q: executeQuery }) : null;
  const executed = executeQuery === baseQuery ? classified : classifyAskLocality(executeQuery);
  const locality = localityContext(executed.kind === 'place' ? executed : classified, zipNote);
  const noCompany = Boolean(result && result.parsed.query.nameQuery && result.results.length === 0 && result.parsed.query.mode !== 'fail_closed');

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:py-14">
      <h1 className="text-3xl font-semibold text-[#0A2540] sm:text-4xl">MoveTrustHub specialist research</h1>
      <p className="mt-3 max-w-3xl text-sm leading-relaxed text-[#1E293B]">Ask interprets the question. Published FMCSA and supported state records answer it. A carrier is not a broker. State registration is not interstate authority. Headquarters is not service territory.</p>
      <div className="mt-7"><SpecialistSearchShell query={baseQuery} filters={{ role: params.role, state: params.state, authority: params.authority }} /></div>
      {classified.kind === 'near_me' ? <div className="mt-10"><AskClarificationBeacon type="unresolved_locality" placeText="near me" /><AskPlacePrompt /></div> : null}
      {classified.kind === 'choose' ? (
        <div className="mt-10">
          <AskClarificationBeacon type="ambiguous_place" placeText={classified.placeText} />
          <section className="rounded-2xl border border-[#E2E8F0] bg-white p-5" data-ask-locality="choose">
            <h2 className="text-2xl font-semibold text-[#0A2540]">Confirm city and state</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#1E293B]">
              {classified.placeText} is in more than one state. Pick one. This search does not guess.
            </p>
            <ul className="mt-4 flex flex-wrap gap-2">
              {classified.options.map((option) => (
                <li key={option.label}>
                  <Link href={option.href} className="inline-flex min-h-11 items-center rounded-full border border-[#E2E8F0] px-4 text-sm font-semibold text-[#0A2540]">
                    {option.label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : null}
      {unresolvedZip ? (
        <div className="mt-10">
          <AskClarificationBeacon type="unresolved_locality" placeText={classified.kind === 'zip' ? classified.zip : ''} />
          <section className="rounded-2xl border border-[#E2E8F0] bg-[#FFF7F3] p-5">
            <h2 className="text-2xl font-semibold text-[#0A2540]">That ZIP did not resolve</h2>
            <p className="mt-2 text-sm text-[#1E293B]">Enter a city and state, or another ZIP. No mover list was guessed.</p>
          </section>
        </div>
      ) : null}
      {result ? <div className="mt-10">
        {noCompany ? <AskClarificationBeacon type="no_company_match" /> : null}
        {result.parsed.query.mode === 'fail_closed' && result.parsed.query.journey?.task === 'UNSUPPORTED_LOCALITY' ? (
          <AskClarificationBeacon type="unresolved_locality" placeText={result.parsed.query.journey.locality?.raw} />
        ) : null}
        <SearchAnalytics dimensions={{ hub: 'move', intent: result.parsed.query.mode, role: result.parsed.query.role, state: result.parsed.query.jurisdiction?.state, hasIdentifier: Boolean(result.parsed.query.identifier), identifierType: result.parsed.query.identifier?.type, authorityFilter: String(result.parsed.query.authorityCurrent ?? ''), hasStateRegistrationFilter: Boolean(result.parsed.query.floridaIm), hasEvidenceFilter: Boolean(result.parsed.query.evidenceFamily), coverageState: result.coverageState, resultCountBucket: searchResultCountBucket(result.pagination.total) }} hasResults={result.results.length > 0 || result.counts.length > 0} />
        <AskMoveResultView result={result} locality={locality} />
      </div> : null}
    </div>
  );
}
