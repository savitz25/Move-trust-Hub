import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { LicenseDisplay } from '@/components/trust/license-display';
import {
  ENTITY_TYPE_NOT_AVAILABLE,
  resolveEntityTypeLabelForProfile,
} from '@/lib/fmcsa/entity-type-display';
import { authorityFieldsForDisplay, companyForRoleDisplay } from '@/lib/fmcsa/authority-display';
import {
  inactiveUsdotRegistrationLabel,
  resolveRegulatoryEvidence,
} from '@/lib/fmcsa/regulatory-evidence';
import {
  buildFmcsaSaferUrl,
  normalizeMc,
  normalizeUsdot,
} from '@/lib/trust/license-verification';
import {
  extractLegalFromFmcsaRaw,
  formatFmcsaDisplayName,
  normalizeCompanyNameKey,
} from '@/lib/companies/public-display-name';
import type { Company } from '@/types';

type Props = {
  company: Pick<
    Company,
    | 'name'
    | 'fmcsaLegalName'
    | 'usdotNumber'
    | 'mcNumber'
    | 'entityType'
    | 'usdotStatus'
    | 'powerUnits'
    | 'services'
    | 'authorityActive'
    | 'outOfService'
    | 'physicalAddress'
    | 'phone'
    | 'email'
    | 'website'
    | 'headquarters'
  >;
  /** Optional raw FMCSA payload for display-time entity type resolution */
  fmcsaRaw?: Record<string, unknown> | null;
  className?: string;
};

function formatPhoneDisplay(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 11 && digits.startsWith('1')) {
    return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  return phone.trim();
}

function telHref(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '');
  return digits || phone.trim();
}

function formatUsdot(value: string): string | null {
  const digits = normalizeUsdot(value);
  return digits ? `DOT ${digits}` : null;
}

function formatMc(value: string): string | null {
  const digits = normalizeMc(value);
  return digits ? `MC-${digits}` : null;
}

function formatUsdotStatus(status: Company['usdotStatus']): string | null {
  if (!status) return null;
  if (status === 'OUT OF SERVICE') return 'Out of Service';
  if (status === 'INACTIVE') return 'Inactive';
  return 'Active';
}

function formatAuthorityStatus(
  company: Pick<Company, 'usdotNumber' | 'mcNumber' | 'authorityActive' | 'outOfService' | 'usdotStatus'>
): string | null {
  if (company.outOfService) return 'Out of Service';
  if (company.authorityActive === true) return 'Active';
  if (company.authorityActive === false) return 'Inactive';

  // An active USDOT registration, or a USDOT or MC number, is not operating authority.
  if (company.usdotStatus === 'OUT OF SERVICE' || company.usdotStatus === 'INACTIVE') {
    return formatUsdotStatus(company.usdotStatus);
  }
  return normalizeUsdot(company.usdotNumber) || normalizeMc(company.mcNumber) ? 'Unknown' : null;
}

function hasFmcsaComplianceContext(
  company: Pick<
    Company,
    'usdotNumber' | 'mcNumber' | 'entityType' | 'usdotStatus' | 'authorityActive' | 'outOfService'
  >
): boolean {
  return Boolean(
    normalizeUsdot(company.usdotNumber) ||
      normalizeMc(company.mcNumber) ||
      company.entityType ||
      company.usdotStatus ||
      company.authorityActive != null ||
      company.outOfService
  );
}

export function FmcsaDotCompliance({ company: source, fmcsaRaw, className = '' }: Props) {
  const sourceWithRaw = { ...source, fmcsaRaw: fmcsaRaw ?? (source as { fmcsaRaw?: Record<string, unknown> | null }).fmcsaRaw ?? null };
  const auth = authorityFieldsForDisplay(sourceWithRaw);
  const company = companyForRoleDisplay(sourceWithRaw);
  const usdotLabel = formatUsdot(company.usdotNumber);
  const mcLabel = auth.mcFormatted ?? formatMc(company.mcNumber);
  const hasFmcsaContext = hasFmcsaComplianceContext(company);

  const evidence = resolveRegulatoryEvidence(sourceWithRaw);
  const entityTypeDisplay = evidence.entityType
    ?? resolveEntityTypeLabelForProfile(
      {
        entityType: company.entityType,
        fmcsaRaw,
        services: company.services,
      },
      hasFmcsaContext
    );

  const physicalAddress =
    company.physicalAddress?.trim() || company.headquarters?.trim() || null;
  const phoneRaw = company.phone?.trim() || null;
  const emailRaw = company.email?.trim() || null;
  const websiteRaw = company.website?.trim() || null;

  const legalFromRaw = extractLegalFromFmcsaRaw(fmcsaRaw);
  const legalNameRaw =
    company.fmcsaLegalName?.trim() || legalFromRaw || null;
  const legalName = legalNameRaw ? formatFmcsaDisplayName(legalNameRaw) : null;
  const publicName = company.name?.trim() || '';
  // Show legal name when it differs from the DBA-preferred public display name.
  const showLegalName =
    legalName &&
    publicName &&
    normalizeCompanyNameKey(legalName) !== normalizeCompanyNameKey(publicName);

  const rows: Array<{
    label: string;
    value: string | null;
    mono?: boolean;
    muted?: boolean;
    href?: string | null;
    wide?: boolean;
  }> = [
    { label: 'Entity Type', value: entityTypeDisplay, muted: entityTypeDisplay === ENTITY_TYPE_NOT_AVAILABLE },
    ...(showLegalName
      ? [{ label: 'Legal Name', value: legalName, wide: true as const }]
      : []),
    { label: 'US DOT Number', value: usdotLabel, mono: true },
    { label: 'MC Number', value: mcLabel, mono: true },
    {
      label: 'US DOT Status',
      value:
        evidence.interstateHhgAuthority === 'inactive'
          ? inactiveUsdotRegistrationLabel(fmcsaRaw ?? sourceWithRaw.fmcsaRaw) ?? 'Inactive'
          : formatUsdotStatus(company.usdotStatus),
    },
    {
      label: 'Authority Status',
      value: auth.citeSnapshot || evidence.source === 'fmcsa_raw'
        ? evidence.authorityStatusText
        : formatAuthorityStatus(company),
      wide: auth.citeSnapshot || evidence.source === 'fmcsa_raw',
    },
    {
      label: 'Power Units',
      value:
        evidence.powerUnits !== null && evidence.powerUnits !== undefined
          ? String(evidence.powerUnits)
          : company.powerUnits !== null && company.powerUnits !== undefined
            ? String(company.powerUnits)
            : null,
    },
    {
      label: 'Physical Address',
      value: physicalAddress,
      wide: true,
    },
    {
      label: 'Phone',
      value: phoneRaw ? formatPhoneDisplay(phoneRaw) : null,
      href: phoneRaw ? `tel:${telHref(phoneRaw)}` : null,
    },
    {
      label: 'Email',
      value: emailRaw,
      href: emailRaw ? `mailto:${emailRaw}` : null,
    },
    {
      label: 'Website',
      value: websiteRaw
        ? websiteRaw.replace(/^https?:\/\//i, '').replace(/\/$/, '')
        : null,
      href: websiteRaw
        ? websiteRaw.startsWith('http')
          ? websiteRaw
          : `https://${websiteRaw}`
        : null,
      wide: true,
    },
  ].filter((row) => row.value);

  if (!rows.length) {
    return <LicenseDisplay company={company} className={className} />;
  }

  const usdot = normalizeUsdot(company.usdotNumber);
  const fmcsaUrl = usdot ? buildFmcsaSaferUrl(usdot) : null;

  return (
    <div className={className}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 text-sm">
        {rows.map((row) => (
          <div key={row.label} className={row.wide ? 'sm:col-span-2' : undefined}>
            <div className="text-muted-foreground text-xs">{row.label}</div>
            <div
              className={
                row.mono
                  ? 'font-mono text-lg'
                  : row.muted
                    ? 'font-medium text-muted-foreground'
                    : 'font-semibold text-foreground'
              }
            >
              {row.href ? (
                <a href={row.href} className="text-primary hover:underline">
                  {row.value}
                </a>
              ) : (
                row.value
              )}
            </div>
          </div>
        ))}
        {fmcsaUrl ? (
          <div className="sm:col-span-2">
            <Link
              href={auth.saferUrl ?? fmcsaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
            >
              Official FMCSA SAFER snapshot
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        ) : null}
        {auth.withheldStoredMc ? (
          <p className="sm:col-span-2 text-sm text-muted-foreground">
            Stored MC {auth.withheldStoredMc} does not match this SAFER snapshot and is not shown
            as the MC number.
          </p>
        ) : null}
        {auth.otherDockets.length > 0 ? (
          <p className="sm:col-span-2 text-sm text-muted-foreground">
            Other docket on this SAFER snapshot: {auth.otherDockets.join(', ')}. This is not an MC
            number.
          </p>
        ) : null}
      </div>
    </div>
  );
}