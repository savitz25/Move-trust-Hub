import type { Company, ServiceType } from '@/types';
import { buildFmcsaSaferUrl, normalizeUsdot } from '@/lib/trust/license-verification';
import {
  findReviewedSaferSnapshot,
  type ReviewedSaferSnapshot,
} from '@/lib/fmcsa/reviewed-safer-snapshots';
import {
  resolveRegulatoryEvidence,
  type RegulatoryEvidenceInput,
} from '@/lib/fmcsa/regulatory-evidence';

export { findReviewedSaferSnapshot };
export type { ReviewedSaferSnapshot };

export const AUTHORITY_STATUS_UNKNOWN = 'Authority status unknown';

type AuthorityCompany = RegulatoryEvidenceInput & {
  services?: Array<string | ServiceType> | null;
};

export type AuthorityFields = {
  citeSnapshot: boolean;
  statusText: string;
  saferUrl: string | null;
  refreshText: string;
  snapshotAsOfLabel: string | null;
  /** MC digits for display, without an MC prefix. Official list when a snapshot exists. */
  mcNumber: string;
  /** Formatted MC label, or null when the stored formatter should be used. */
  mcFormatted: string | null;
  withheldStoredMc: string | null;
  serviceScope: Company['serviceScope'];
  entityType: string | null;
  legalName: string | null;
  dbaName: string | null;
  suppressIntrastate: boolean;
  otherDockets: string[];
  roleHeadline: string | null;
  roleDetail: string | null;
};

function usdotKey(value: string | null | undefined): string {
  return normalizeUsdot(value ?? '');
}

function storedRefresh(checkedAt: string | null | undefined): string {
  if (!checkedAt?.trim()) return 'FMCSA data not yet refreshed';
  const parsed = new Date(checkedAt);
  if (Number.isNaN(parsed.getTime())) return 'FMCSA data not yet refreshed';
  const label = parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return `Last verified ${label} (UTC)`;
}

export function authorityFieldsForDisplay(company: AuthorityCompany): AuthorityFields {
  const evidence = resolveRegulatoryEvidence(company);
  const saferUrl = evidence.saferUrl
    ?? (usdotKey(company.usdotNumber) && usdotKey(company.usdotNumber) !== '0'
      ? buildFmcsaSaferUrl(company.usdotNumber ?? '')
      : null);

  if (!evidence.citeSnapshot && evidence.source !== 'fmcsa_raw') {
    return {
      citeSnapshot: false,
      statusText:
        evidence.authorityStatusText === 'Active'
          ? 'Active'
          : evidence.authorityStatusText === 'Inactive or revoked'
            ? 'Inactive or revoked'
            : evidence.authorityStatusText === 'Out-of-service order reported'
              ? 'Out-of-service order reported'
              : AUTHORITY_STATUS_UNKNOWN,
      saferUrl,
      refreshText: storedRefresh(company.fmcsaLastChecked),
      snapshotAsOfLabel: null,
      mcNumber: evidence.mcDigits || company.mcNumber?.trim() || '',
      mcFormatted: null,
      withheldStoredMc: null,
      serviceScope: evidence.serviceScope ?? company.serviceScope,
      entityType: company.entityType ?? evidence.entityType,
      legalName: evidence.legalName ?? company.fmcsaLegalName ?? null,
      dbaName: evidence.dbaName,
      suppressIntrastate: false,
      otherDockets: [],
      roleHeadline: null,
      roleDetail: null,
    };
  }

  return {
    citeSnapshot: evidence.citeSnapshot,
    statusText: evidence.authorityStatusText,
    saferUrl,
    refreshText: evidence.refreshText,
    snapshotAsOfLabel: evidence.snapshotAsOfLabel,
    mcNumber: evidence.mcDigits,
    mcFormatted: evidence.mcFormatted,
    withheldStoredMc: evidence.withheldStoredMc,
    serviceScope: evidence.serviceScope,
    entityType: evidence.entityType,
    legalName: evidence.legalName,
    dbaName: evidence.dbaName,
    suppressIntrastate: evidence.suppressIntrastate,
    otherDockets: evidence.otherDockets,
    roleHeadline: evidence.roleHeadline,
    roleDetail: evidence.roleDetail,
  };
}

/** Profile role/identity copy. Does not write the stored company. */
export function companyForRoleDisplay<T extends AuthorityCompany>(company: T): T {
  const auth = authorityFieldsForDisplay(company);
  if (!auth.citeSnapshot && !auth.suppressIntrastate && auth.entityType === (company.entityType ?? null)) {
    if (!company.fmcsaRaw) return company;
  }
  const evidence = resolveRegulatoryEvidence(company);
  const services = (
    Array.isArray(company.services)
      ? company.services.filter((item) =>
          evidence.suppressIntrastate ? !/^local\s*mover$/i.test(String(item)) : true,
        )
      : company.services
  ) as T['services'];
  return {
    ...company,
    mcNumber: company.identifierIntegrity ? '' : evidence.mcDigits || company.mcNumber,
    serviceScope: evidence.serviceScope ?? company.serviceScope,
    entityType: evidence.entityType ?? company.entityType,
    fmcsaLegalName: evidence.legalName ?? company.fmcsaLegalName,
    authorityActive:
      evidence.authorityActive === true || evidence.authorityActive === false
        ? evidence.authorityActive
        : company.authorityActive,
    usdotStatus:
      evidence.interstateHhgAuthority === 'inactive'
        ? 'INACTIVE'
        : 'usdotStatus' in company
          ? (company as { usdotStatus?: Company['usdotStatus'] }).usdotStatus
          : undefined,
    services,
  };
}
