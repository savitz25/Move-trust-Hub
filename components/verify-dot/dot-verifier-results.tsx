'use client';

import React from 'react';
import Link from 'next/link';
import { AssociationDisclosure } from '@/components/company/association-disclosure';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ExternalLink,
  SearchX,
  ShieldCheck,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { VerifyDotResult } from '@/actions/verify-dot';
import { FmcsaStructuredPreview } from '@/components/suggestions/fmcsa-structured-preview';
import { SuggestCompanyCta } from '@/components/suggestions/suggest-company-cta';
import { DotVerifierNotListedCta } from '@/components/verify-dot/dot-verifier-not-listed-cta';
import { fmcsaPreviewFromVerifyResult } from '@/lib/suggestions/from-verify';
import { activeBrokerInterstateUserMessage } from '@/lib/fmcsa/authority-routing';
import { resolveVerifyDotBannerState } from '@/lib/verify-dot/banner-state';
import { parseCarrierNumber } from '@/lib/verify-dot/schema';
import { safetyRatingLabel } from '@/lib/verify-dot/authority-load';
import { buildReviewPageUrl } from '@/lib/reviews/review-url';
import { slugFromCarrier } from '@/lib/reviews/schema';

const ADD_DIRECTORY_LABEL = 'Add This Company to Our Directory';
const ADD_LOCAL_LABEL = 'Add as Local / In-State Mover';
const ADD_BROKER_LABEL = 'Add This Broker to Our Directory';

type Props = {
  result: VerifyDotResult;
  sourcePage?: string;
  /** Name + state from the search form when user arrived via Name search */
  prefillName?: string;
  prefillState?: string;
};

export function DotVerifierResults({
  result,
  sourcePage = '/verify-dot',
  prefillName,
  prefillState,
}: Props) {
  if (!result.success) return null;

  if(result.identifierIntegrity) return <div className="min-w-0"><h2 className="text-xl font-semibold">Identifier association needs review</h2><AssociationDisclosure integrity={result.identifierIntegrity}/>{result.submittedIdentifierUrl?<a className="inline-flex min-h-11 items-center underline" href={result.submittedIdentifierUrl} target="_blank" rel="noopener noreferrer">Inspect the submitted MC separately; company association unconfirmed</a>:null}{result.directorySlug?<Link className="my-3 block underline" href={`/companies/${result.directorySlug}`}>Research the USDOT company record</Link>:null}</div>;
  const preview = result.preview;
  const inDirectory = Boolean(result.directorySlug);
  const hasPreview = Boolean(preview?.legalName);
  const saferUrl = result.saferUrl;
  const carrierQuery = result.displayNumber ?? '';
  const validCarrier = carrierQuery ? parseCarrierNumber(carrierQuery) : null;
  const reviewHref = buildReviewPageUrl({
    carrier: carrierQuery || undefined,
    slug: validCarrier ? slugFromCarrier(validCarrier.type, validCarrier.value) : undefined,
    sourcePage,
  });
  const dotPreviewForSuggest = fmcsaPreviewFromVerifyResult(result);
  const showAddToDirectory = !inDirectory && Boolean(validCarrier) && hasPreview;
  const notListedName =
    prefillName?.trim() ||
    preview?.dbaName ||
    preview?.legalName ||
    '';
  const notListedState =
    prefillState?.trim().toUpperCase().slice(0, 2) ||
    preview?.addressState?.trim().toUpperCase().slice(0, 2) ||
    '';

  const banner = resolveVerifyDotBannerState({
    usdotStatus: preview?.usdotStatus ?? null,
    statusCode: preview?.statusCode ?? null,
    allowedToOperate: preview?.allowedToOperate ?? null,
    commonAuthorityStatus: preview?.commonAuthorityStatus ?? null,
    contractAuthorityStatus: preview?.contractAuthorityStatus ?? null,
    brokerAuthorityStatus: preview?.brokerAuthorityStatus ?? null,
    authorityStatus: preview?.authorityStatus ?? null,
    supplementalAuthorityStatus: preview?.supplementalAuthorityStatus ?? null,
    supplementalAuthorityType: preview?.supplementalAuthorityType ?? null,
    entityType: preview?.entityType ?? null,
    outOfService: preview?.outOfService ?? null,
    authorityRecordMissing: result.authorityLookup?.status === 'missing',
  });
  const authorityUnavailable = banner.kind === 'authority_unavailable';
  const safetyLabel = safetyRatingLabel(preview?.safetyRating);

  /** ACTIVE pure broker → interstate (ignore OA Not Authorized) */
  const activeBrokerPath = hasPreview && Boolean(preview) && banner.kind === 'active_broker';

  /** USDOT active carrier without interstate OA → local only (not brokers) */
  const directoryShowsInterstate =
    inDirectory &&
    Boolean(preview?.authorityStatus) &&
    /common:\s*active|contract:\s*active|broker:\s*active|household goods|authorized for/i.test(
      preview?.authorityStatus ?? '',
    );
  const inactiveUsdotWarning = hasPreview && Boolean(preview) && banner.inactiveWarning;
  const forceLocalFromAuthority =
    hasPreview &&
    Boolean(preview) &&
    !activeBrokerPath &&
    !directoryShowsInterstate &&
    !inactiveUsdotWarning &&
    banner.forceLocalFromAuthority;

  const statusBanner = authorityUnavailable ? null : inDirectory ? (
    <div
      className="flex items-start gap-3 rounded-lg border border-primary/25 bg-primary/10 p-4"
      role="status"
    >
      <CheckCircle2 className="h-5 w-5 shrink-0 text-primary mt-0.5" aria-hidden="true" />
      <div>
        <p className="font-medium text-foreground">
          We found this company in our directory
        </p>
        <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
          Below is what Move Trust Hub has on file for{' '}
          <strong>{result.displayNumber}</strong>. Compare this carrier in our
          directory or open the official FMCSA record when you&apos;re ready.
        </p>
      </div>
    </div>
  ) : hasPreview ? (
    <div
      className="flex items-start gap-3 rounded-lg border bg-muted/40 p-4"
      role="status"
    >
      <ShieldCheck className="h-5 w-5 shrink-0 text-muted-foreground mt-0.5" aria-hidden="true" />
      <div>
        <p className="font-medium text-foreground">
          FMCSA verified — not yet in our directory
        </p>
        <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
          We pulled structured licensing data from FMCSA for{' '}
          <strong>{result.displayNumber}</strong>. Review the details below, then add
          this carrier to Move Trust Hub without leaving the site.
        </p>
      </div>
    </div>
  ) : (
    <div
      className="flex items-start gap-3 rounded-lg border border-amber-200/80 bg-amber-50/80 dark:border-amber-900/40 dark:bg-amber-950/30 p-4"
      role="status"
    >
      <SearchX className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400 mt-0.5" aria-hidden="true" />
      <div>
        <p className="font-medium text-foreground">
          No FMCSA preview available
        </p>
        <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
          We couldn&apos;t pull structured data for <strong>{result.displayNumber}</strong>.
          Open the official FMCSA SAFER record to confirm authority status before you book.
        </p>
      </div>
    </div>
  );

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
      {statusBanner}

      {activeBrokerPath ? (
        <div
          className="flex items-start gap-3 rounded-lg border border-sky-300/90 bg-sky-50 p-4 dark:border-sky-800/60 dark:bg-sky-950/40"
          role="status"
        >
          <ShieldCheck
            className="h-5 w-5 shrink-0 text-sky-700 dark:text-sky-400 mt-0.5"
            aria-hidden="true"
          />
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium text-sky-950 dark:text-sky-50">
                Active FMCSA broker
              </p>
              <Badge
                variant="outline"
                className="border-sky-400/80 bg-sky-100/80 text-sky-950 dark:border-sky-700 dark:bg-sky-900/50 dark:text-sky-50"
              >
                Interstate directory
              </Badge>
            </div>
            <p className="text-sm text-sky-950/90 dark:text-sky-50/90 leading-relaxed">
              {activeBrokerInterstateUserMessage()}
            </p>
            {preview?.entityType ? (
              <p className="text-xs font-mono text-sky-900/70 dark:text-sky-100/70">
                Entity type: {preview.entityType}
                {preview.authorityStatus ? ` · Authority: ${preview.authorityStatus}` : ''}
              </p>
            ) : preview?.authorityStatus ? (
              <p className="text-xs font-mono text-sky-900/70 dark:text-sky-100/70">
                Authority: {preview.authorityStatus}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {inactiveUsdotWarning ? (
        <div
          className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4"
          role="status"
        >
          <AlertTriangle
            className="h-5 w-5 shrink-0 text-destructive mt-0.5"
            aria-hidden="true"
          />
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium text-foreground">
                {banner.headline}
              </p>
              {banner.badge ? (
                <Badge variant="outline">{banner.badge}</Badge>
              ) : null}
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {banner.detail}
            </p>
            {preview?.authorityStatus ? (
              <p className="text-xs font-mono text-muted-foreground">
                Authority: {preview.authorityStatus}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {authorityUnavailable ? (
        <div
          className="flex items-start gap-3 rounded-lg border border-sky-300/90 bg-sky-50 p-4 dark:border-sky-800/60 dark:bg-sky-950/40"
          role="status"
        >
          <SearchX
            className="h-5 w-5 shrink-0 text-sky-800 dark:text-sky-300 mt-0.5"
            aria-hidden="true"
          />
          <div className="space-y-2 min-w-0">
            <p className="text-sm text-sky-950 dark:text-sky-50 leading-relaxed">
              We couldn't load the current FMCSA authority record right now. This is not a finding about the company.{' '}
              {saferUrl ? (
                <a
                  href={saferUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold underline underline-offset-2"
                >
                  Open the official FMCSA SAFER record.
                </a>
              ) : (
                'Open the official FMCSA SAFER record.'
              )}
            </p>
            {result.storedAuthority ? (
              <p className="text-sm text-sky-950/90 dark:text-sky-50/90 leading-relaxed">
                <span className="font-semibold">Stored record as of {result.storedAuthority.asOfLabel}.</span>{' '}
                {result.storedAuthority.text}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {forceLocalFromAuthority ? (
        <div
          className="flex items-start gap-3 rounded-lg border border-amber-300/90 bg-amber-50 p-4 dark:border-amber-800/60 dark:bg-amber-950/40"
          role="status"
        >
          <AlertTriangle
            className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400 mt-0.5"
            aria-hidden="true"
          />
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium text-amber-950 dark:text-amber-50">
                No interstate operating authority
              </p>
              <Badge
                variant="outline"
                className="border-amber-400/80 bg-amber-100/80 text-amber-950 dark:border-amber-700 dark:bg-amber-900/50 dark:text-amber-50"
              >
                Local / in-state only
              </Badge>
            </div>
            <p className="text-sm text-amber-950/90 dark:text-amber-50/90 leading-relaxed">
              This USDOT may show as active, but FMCSA lists no interstate Operating Authority
              (Not Authorized). Many legitimate local movers register a USDOT for customer trust
              without applying for interstate authority. Treat this carrier as{' '}
              <strong>local / in-state only</strong> — not an interstate mover.
            </p>
            {preview?.authorityStatus ? (
              <p className="text-xs font-mono text-amber-900/70 dark:text-amber-100/70">
                Authority: {preview.authorityStatus}
              </p>
            ) : null}
            {!inDirectory ? (
              <p className="text-xs text-amber-900/80 dark:text-amber-100/80 leading-relaxed">
                If you add them to Move Trust Hub, onboarding will use the local/county funnel and
                keep useful FMCSA contact data (name, address, phone).
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {hasPreview && preview ? (
        <>
          <FmcsaStructuredPreview
            preview={preview}
            displayNumber={carrierQuery}
            inDirectory={inDirectory}
          />

          {result.directorySlug ? (
            <div className="rounded-lg border bg-background/80 p-3 text-sm">
              <Building2 className="inline h-4 w-4 mr-1.5 text-primary" />
              See reviews, service areas, and more on our{' '}
              <Link
                href={`/companies/${result.directorySlug}`}
                className="font-medium text-primary underline underline-offset-2"
              >
                {result.directoryName} profile →
              </Link>
            </div>
          ) : null}
        </>
      ) : null}

      <div className="flex flex-col sm:flex-row gap-3">
        {inDirectory || hasPreview ? (
          <>
            {result.directorySlug ? (
              <Button asChild size="lg" className="gap-2 min-h-[48px] flex-1">
                <Link href={`/companies/${result.directorySlug}`}>
                  Open research profile
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            ) : null}
            <Button
              asChild
              size="lg"
              variant={result.directorySlug ? 'outline' : 'default'}
              className="gap-2 min-h-[48px] flex-1"
            >
              <Link
                href={
                  result.directorySlug
                    ? `/compare?add=${encodeURIComponent(result.directorySlug)}`
                    : '/compare'
                }
              >
                Compare movers
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            {saferUrl ? (
              <Button
                asChild
                variant="outline"
                size="lg"
                className="gap-2 min-h-[48px]"
              >
                <a href={saferUrl} target="_blank" rel="noopener noreferrer">
                  Official FMCSA SAFER record
                  <ExternalLink className="h-4 w-4" />
                </a>
              </Button>
            ) : null}
          </>
        ) : saferUrl ? (
          <Button asChild size="lg" className="gap-2 min-h-[48px] flex-1">
            <a href={saferUrl} target="_blank" rel="noopener noreferrer">
              View Official FMCSA SAFER Report
              <ExternalLink className="h-4 w-4" />
            </a>
          </Button>
        ) : null}
      </div>

      <div className="rounded-lg border bg-muted/20 p-4 text-sm">
        <p className="font-medium text-foreground mb-2">Continue research</p>
        <ul className="space-y-1.5 text-muted-foreground list-disc pl-5">
          <li>
            <Link href="/moving-calculator" className="text-primary font-medium underline-offset-2 hover:underline">
              Estimate move volume
            </Link>{' '}
            for fairer written estimates
          </li>
          <li>
            <Link href="/local-movers" className="text-primary font-medium underline-offset-2 hover:underline">
              County local mover guides
            </Link>{' '}
            with Local vs Regional labels
          </li>
          <li>
            <Link href="/my-move" className="text-primary font-medium underline-offset-2 hover:underline">
              Save this carrier in My Move
            </Link>{' '}
            (optional workspace)
          </li>
          <li>
            <Link href="/about/methodology" className="text-primary font-medium underline-offset-2 hover:underline">
              Trust Center methodology
            </Link>
          </li>
        </ul>
      </div>

      {showAddToDirectory ? (
        <div
          className={
            forceLocalFromAuthority
              ? 'rounded-lg border-2 border-amber-300/80 bg-amber-50/50 p-5 text-center space-y-3 dark:border-amber-800/50 dark:bg-amber-950/20'
              : 'rounded-lg border-2 border-primary/25 bg-primary/5 p-5 text-center space-y-3'
          }
        >
          <Badge variant="secondary" className="mb-1">
            {forceLocalFromAuthority
              ? 'Local / county pages only'
              : activeBrokerPath
                ? 'Active broker · interstate directory'
                : 'Not in directory'}
          </Badge>
          <p className="text-sm text-muted-foreground">
            {forceLocalFromAuthority
              ? `Add ${preview?.dbaName || preview?.legalName || carrierQuery} as a local/in-state mover. We’ll keep FMCSA name, address, and phone, then finish with Google, website, and county selection — not the main interstate directory.`
              : activeBrokerPath
                ? `Add ${preview?.dbaName || preview?.legalName || carrierQuery} as an FMCSA-active broker on the main interstate directory. Carrier operating authority may show Not Authorized — that is expected for brokers.`
                : hasPreview
                  ? `Add ${preview?.legalName ?? carrierQuery} to Move Trust Hub using verified FMCSA data.`
                  : 'Submit this carrier for review — we will verify it against FMCSA before publishing.'}
          </p>
          <SuggestCompanyCta
            sourcePage={sourcePage}
            carrierQuery={carrierQuery}
            dotPreview={dotPreviewForSuggest}
            className="min-h-[48px]"
            label={
              forceLocalFromAuthority
                ? ADD_LOCAL_LABEL
                : activeBrokerPath
                  ? ADD_BROKER_LABEL
                  : ADD_DIRECTORY_LABEL
            }
          />
        </div>
      ) : null}

      <DotVerifierNotListedCta
        sourcePage={sourcePage}
        companyName={notListedName}
        stateCode={notListedState}
        carrierQuery={carrierQuery}
        context="dot-results"
      />

      <p className="text-xs text-muted-foreground">
        {saferUrl ? (
          <>
            Prefer the government source?{' '}
            <a
              href={saferUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2 hover:text-foreground"
            >
              Open {result.displayNumber} on safer.fmcsa.dot.gov
            </a>
            {' · '}
          </>
        ) : null}
        <Link href={reviewHref} className="underline underline-offset-2 hover:text-foreground">
          Leave a moderated review
        </Link>
      </p>

      <p className="text-xs text-muted-foreground flex items-start gap-2">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        Move Trust Hub is not affiliated with FMCSA. Always confirm current
        licensing on the official government site before signing a contract.
      </p>
    </div>
  );
}
