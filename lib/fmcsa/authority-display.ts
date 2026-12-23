import type { Company, ServiceType } from '@/types';
import { buildFmcsaSaferUrl, normalizeUsdot } from '@/lib/trust/license-verification';
import {
  reviewedSaferSnapshots,
  type ReviewedSaferSnapshot,
} from '@/lib/fmcsa/reviewed-safer-snapshots';

export const AUTHORITY_STATUS_UNKNOWN = 'Authority status unknown';

type AuthorityCompany = {
  usdotNumber?: string | null;
  mcNumber?: string | null;
  authorityActive?: boolean | null;
  outOfService?: boolean | null;
  fmcsaLastChecked?: string | null;
  serviceScope?: Company['serviceScope'];
  entityType?: string | null;
  fmcsaLegalName?: string | null;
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

export function findReviewedSaferSnapshot(
  usdot: string | null | undefined,
): ReviewedSaferSnapshot | null {
  const key = usdotKey(usdot);
  if (!key || key === '0') return null;
  return reviewedSaferSnapshots.find((row) => usdotKey(row.usdot) === key) ?? null;
}

function mcDigitGroups(value: string | null | undefined): string[] {
  if (!value?.trim()) return [];
  return value
    .split(/[^0-9]+/)
    .map((part) => part.replace(/^0+/, ''))
    .filter((part) => part.length > 0);
}

function formatUtcDay(isoDate: string): string {
  const parsed = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate.slice(0, 10);
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function directoryRefresh(checkedAt: string | null | undefined): string {
  if (!checkedAt?.trim()) return 'Directory FMCSA refresh date: not yet recorded.';
  const parsed = new Date(checkedAt);
  if (Number.isNaN(parsed.getTime())) {
    return 'Directory FMCSA refresh date: not yet recorded.';
  }
  const label = parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return `Directory FMCSA refresh: ${label} (UTC).`;
}

function snapshotRoleCopy(snapshot: ReviewedSaferSnapshot): { headline: string; detail: string } {
  if (snapshot.householdGoodsMotorCarrier && snapshot.householdGoodsBroker) {
    return {
      headline: 'Carrier + Broker',
      detail:
        'This company holds both household-goods carrier and broker authority on the cited FMCSA SAFER snapshot. Confirm in writing whether it will haul the load itself or arrange a third-party carrier.',
    };
  }
  if (snapshot.householdGoodsBroker) {
    return {
      headline: 'Household-goods broker',
      detail:
        'This company arranges household-goods transportation on the cited FMCSA SAFER snapshot. Carrier authority is not listed on that snapshot.',
    };
  }
  if (snapshot.householdGoodsMotorCarrier) {
    return {
      headline: 'Interstate household-goods carrier',
      detail:
        'The cited FMCSA SAFER snapshot lists motor carrier of household goods authority. Confirm the current SAFER record before booking.',
    };
  }
  return {
    headline: 'Federal role not stated as household goods',
    detail:
      'The cited FMCSA SAFER snapshot does not list household-goods carrier or broker authority. The authority sentence is the operating-authority line from that snapshot.',
  };
}

function storedStatus(company: AuthorityCompany): string {
  if (company.outOfService) return 'Out-of-service order reported';
  if (company.authorityActive === false) return 'Inactive or revoked';
  if (company.authorityActive === true) return 'Active';
  return AUTHORITY_STATUS_UNKNOWN;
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
  const snapshot = findReviewedSaferSnapshot(company.usdotNumber);
  const saferUrl = snapshot
    ? snapshot.url
    : usdotKey(company.usdotNumber) && usdotKey(company.usdotNumber) !== '0'
      ? buildFmcsaSaferUrl(company.usdotNumber ?? '')
      : null;

  if (!snapshot) {
    return {
      citeSnapshot: false,
      statusText: storedStatus(company),
      saferUrl,
      refreshText: storedRefresh(company.fmcsaLastChecked),
      snapshotAsOfLabel: null,
      mcNumber: company.mcNumber?.trim() ?? '',
      mcFormatted: null,
      withheldStoredMc: null,
      serviceScope: company.serviceScope,
      entityType: company.entityType ?? null,
      legalName: company.fmcsaLegalName ?? null,
      dbaName: null,
      suppressIntrastate: false,
      otherDockets: [],
      roleHeadline: null,
      roleDetail: null,
    };
  }

  const roleCopy = snapshotRoleCopy(snapshot);

  const official = snapshot.mcNumbers.map((value) => value.replace(/^0+/, ''));
  const storedParts = mcDigitGroups(company.mcNumber);
  const storedMatches =
    storedParts.length > 0 && storedParts.every((part) => official.includes(part));
  const withheldStoredMc =
    storedParts.length > 0 && !storedMatches ? company.mcNumber?.trim() || null : null;
  const asOfLabel = formatUtcDay(snapshot.asOf);
  const refreshParts = [
    `SAFER snapshot as of ${asOfLabel}.`,
    directoryRefresh(company.fmcsaLastChecked),
  ];
  if (snapshot.registrationNote) refreshParts.push(snapshot.registrationNote);

  return {
    citeSnapshot: true,
    statusText: snapshot.authorityText,
    saferUrl,
    refreshText: refreshParts.join(' '),
    snapshotAsOfLabel: asOfLabel,
    mcNumber: official.join(', '),
    mcFormatted: official.map((value) => `MC-${value}`).join(' and '),
    withheldStoredMc,
    serviceScope: snapshot.operation,
    entityType: snapshot.entityType,
    legalName: snapshot.legalName,
    dbaName: snapshot.dbaName,
    suppressIntrastate: snapshot.operation === 'interstate',
    otherDockets: [...snapshot.otherDockets],
    roleHeadline: roleCopy.headline,
    roleDetail: roleCopy.detail,
  };
}

/** Profile role/identity copy. Does not write the stored company. */
export function companyForRoleDisplay<T extends AuthorityCompany>(company: T): T {
  const auth = authorityFieldsForDisplay(company);
  if (!auth.citeSnapshot) return company;
  const services = (
    Array.isArray(company.services)
      ? company.services.filter((item) => !/^local\s*mover$/i.test(String(item)))
      : company.services
  ) as T['services'];
  return {
    ...company,
    mcNumber: auth.mcNumber,
    serviceScope: auth.serviceScope ?? company.serviceScope,
    entityType: auth.entityType,
    fmcsaLegalName: auth.legalName ?? company.fmcsaLegalName,
    services,
  };
}
