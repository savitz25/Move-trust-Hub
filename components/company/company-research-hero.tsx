import { AssociationDisclosure } from './association-disclosure';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { CopyIdentifierButton } from '@/components/company/copy-identifier-button';
import { CompanyFactsAnswer } from '@/components/company/company-facts-answer';
import { ProfileResearchAnalytics } from '@/components/company/profile-research-analytics';
import { SaveMoverButton } from '@/components/save-my-move/save-mover-button';
import { buildCompaniesSearchHref, buildVerifyDotHref } from '@/lib/directory/verify-dot-link';
import { namesDiffer } from '@/lib/company/research-profile';
import { authorityFieldsForDisplay, companyForRoleDisplay } from '@/lib/fmcsa/authority-display';
import { resolveRegulatoryEvidenceFromCompany } from '@/lib/fmcsa/regulatory-evidence';
import { displayUsdotNumber } from '@/lib/trust/license-verification';
import { shopperBrandFor } from '@/lib/companies/shopper-brand';
import type { ProfileFactsModel } from '@/components/company/profile-facts-copy';
import type { Company } from '@/types';

function authoritySourceLabel(active: boolean | null | undefined): string {
  if (active === true) return 'FMCSA operating authority: Active';
  if (active === false) return 'FMCSA operating authority: Inactive';
  return 'FMCSA operating authority: Not on file';
}

export function CompanyResearchHero({
  company,
  duplicateNameCount = 0,
  facts,
}: {
  company: Company;
  duplicateNameCount?: number;
  facts?: ProfileFactsModel;
}) {
  const evidence = resolveRegulatoryEvidenceFromCompany(company);
  const shown = companyForRoleDisplay(company);
  const auth = authorityFieldsForDisplay(company);
  const legalDiffers = namesDiffer(shown);
  const legal = shown.fmcsaLegalName?.trim() || evidence.legalName || null;
  const alsoKnownAs = shopperBrandFor(company)?.alsoKnownAs?.trim() || '';
  const usdot = displayUsdotNumber(company.usdotNumber);
  const mc = shown.mcNumber?.trim() || evidence.mcDigits || '';
  const verifyHref = usdot
    ? buildVerifyDotHref(`DOT ${usdot}`, { type: 'DOT', value: usdot.replace(/\D/g, ''), display: `DOT ${usdot}` })
    : mc
      ? buildVerifyDotHref(`MC ${mc}`, { type: 'MC', value: mc.replace(/\D/g, ''), display: `MC ${mc}` })
      : '/verify-dot';

  const actionClass =
    'inline-flex min-h-11 w-full items-center justify-center rounded-lg px-4 text-sm font-medium sm:w-auto';

  return (
    <header
      data-research-hero
      className="mb-8 min-w-0 overflow-x-clip rounded-2xl border border-border/80 bg-card px-4 py-5 shadow-sm sm:px-6 sm:py-6"
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
        Company research record
      </p>
      <h1 className="mt-2 break-words text-2xl font-semibold tracking-tight text-[#0A2540] sm:text-3xl md:text-4xl">
        {company.name}
      </h1>
      {alsoKnownAs && alsoKnownAs.toLowerCase() !== company.name.trim().toLowerCase() ? (
        <p className="mt-2 break-words text-base leading-relaxed text-[#1E293B]">
          <span className="text-sm font-medium text-muted-foreground">Legal name: </span>
          {alsoKnownAs}
        </p>
      ) : null}
      {legalDiffers ? (
        <p className="mt-2 break-words text-base leading-relaxed text-[#1E293B]">
          <span className="text-sm font-medium text-muted-foreground">FMCSA legal entity: </span>
          {legal}
        </p>
      ) : null}

      {facts ? <CompanyFactsAnswer facts={facts} /> : null}

      <AssociationDisclosure integrity={company.identifierIntegrity} />
      {duplicateNameCount > 1 ? (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-sm leading-relaxed text-amber-950">
          <p>
            {duplicateNameCount} published profiles use this same public name. Confirm the USDOT or MC
            number on your paperwork.
          </p>
          <Link
            className="mt-1 inline-flex min-h-11 items-center font-semibold underline-offset-2 hover:underline"
            href={buildCompaniesSearchHref(company.name)}
            data-profile-event="profile_duplicate_brand_search_clicked"
          >
            Search this brand
          </Link>
        </div>
      ) : null}

      {company.headquarters?.trim() ? (
        <p className="mt-3 text-sm text-[#1E293B]">
          <span className="font-medium">Headquarters: </span>
          <span className="break-words">{company.headquarters.trim()}</span>
        </p>
      ) : null}

      {auth.withheldStoredMc ? (
        <p className="mt-2 text-sm leading-relaxed text-[#1E293B]">
          Stored MC {auth.withheldStoredMc} does not match this SAFER snapshot and is not shown
          as the MC number.
        </p>
      ) : null}
      {auth.otherDockets.length > 0 ? (
        <p className="mt-2 text-sm leading-relaxed text-[#1E293B]">
          Other docket on this SAFER snapshot: {auth.otherDockets.join(', ')}. This is not an MC
          number.
        </p>
      ) : null}

      <div className="mt-4 flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Link
          href={verifyHref}
          className={`${actionClass} bg-[#0A2540] font-semibold text-white`}
          data-profile-event="profile_verify_dot_clicked"
        >
          Verify DOT
        </Link>
        <div className="grid grid-cols-2 gap-2 sm:contents">
          {usdot ? <CopyIdentifierButton label="USDOT" value={usdot} /> : null}
          {mc ? <CopyIdentifierButton label="MC" value={mc} /> : null}
        </div>
        <Button asChild className="min-h-11 w-full sm:w-auto">
          <Link href={`/compare?add=${company.slug}`} data-profile-event="profile_compare_clicked">
            Compare
          </Link>
        </Button>
        <SaveMoverButton
          companySlug={company.slug}
          companyName={company.name}
          variant="button"
          className="min-h-11 w-full sm:w-auto"
        />
        <Link href="/#plan-your-move" className={`${actionClass} border`}>
          Plan your move
        </Link>
      </div>

      <details
        className="mt-3 min-w-0 rounded-lg border px-3 py-1"
        data-profile-event="profile_trace_opened"
      >
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-[#0A2540]">
          Trace this record
        </summary>
        <div className="-mx-1 mt-3 overflow-x-auto text-sm">
          <table className="w-full min-w-[16rem] text-left">
            <caption className="sr-only">Provenance for core identity facts</caption>
            <thead>
              <tr className="text-xs uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="py-1 pr-3">Fact</th>
                <th scope="col" className="py-1 pr-3">Source</th>
                <th scope="col" className="py-1">Limitation</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row" className="py-1 pr-3 font-medium">Public name</th>
                <td className="py-1 pr-3">Directory display name</td>
                <td className="py-1">May differ from the FMCSA legal entity.</td>
              </tr>
              <tr>
                <th scope="row" className="py-1 pr-3 font-medium">USDOT / MC</th>
                <td className="py-1 pr-3">FMCSA identifier fields</td>
                <td className="py-1">Confirm on FMCSA SAFER. Numbers can change after the latest refresh.</td>
              </tr>
              <tr>
                <th scope="row" className="py-1 pr-3 font-medium">Authority</th>
                <td className="py-1 pr-3">{authoritySourceLabel(evidence.authorityActive)}</td>
                <td className="py-1">Regulatory record only — not endorsement.</td>
              </tr>
              <tr>
                <th scope="row" className="py-1 pr-3 font-medium">Latest refresh</th>
                <td className="py-1 pr-3">Latest observed FMCSA refresh</td>
                <td className="py-1">Latest observed refresh for this profile, not a quality date.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
      <ProfileResearchAnalytics slug={company.slug} />
    </header>
  );
}
