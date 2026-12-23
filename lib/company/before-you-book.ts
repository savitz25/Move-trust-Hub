import type { Company } from '@/types';
import { formatObservedRefresh, researchRole, type ResearchRole } from '@/lib/company/research-profile';
import { getComplaintEvidence } from '@/lib/trust/profile-metrics';
import { assessLicense, buildFmcsaSaferUrl, normalizeUsdot } from '@/lib/trust/license-verification';
import { buildVerifyDotHref } from '@/lib/directory/verify-dot-link';

export const BEFORE_YOU_BOOK_TITLE = 'Before you book';
export const BEFORE_YOU_BOOK_SUBTITLE =
  'Illustrative evidence checklist — not a mover rating';

export type BeforeYouBookRow = {
  id:
    | 'usdot-identity'
    | 'hhg-authority'
    | 'business-role'
    | 'insurance'
    | 'complaints'
    | 'freshness';
  label: string;
  value: string;
  detail: string;
  href: string | null;
  hrefLabel: string | null;
};

export type BeforeYouBookModel = {
  title: typeof BEFORE_YOU_BOOK_TITLE;
  subtitle: typeof BEFORE_YOU_BOOK_SUBTITLE;
  rows: readonly BeforeYouBookRow[];
};

function officialRecordUrl(company: Pick<Company, 'usdotNumber' | 'identifierIntegrity'>): string | null {
  const fromIntegrity = company.identifierIntegrity?.officialUrl?.trim();
  if (fromIntegrity) return fromIntegrity;
  const usdot = normalizeUsdot(company.usdotNumber);
  if (!usdot || usdot === '0') return null;
  return buildFmcsaSaferUrl(company.usdotNumber);
}

function usdotIdentity(company: Pick<Company, 'usdotNumber' | 'mcNumber' | 'identifierIntegrity'>): BeforeYouBookRow {
  const assessment = assessLicense(company.usdotNumber, company.mcNumber);
  const stored = assessment.normalizedUsdot;
  const integrity = company.identifierIntegrity;
  const corroborated =
    !integrity || (Boolean(stored) && integrity.corroboratedUsdot === stored);
  const matched = assessment.isDisplayable && Boolean(stored) && corroborated;
  const href = matched ? officialRecordUrl(company) : officialRecordUrl(company);
  return {
    id: 'usdot-identity',
    label: 'USDOT identity',
    value: matched ? 'Matched' : 'Not matched',
    detail: matched
      ? `Stored USDOT ${stored} is the identity on this profile.`
      : 'This profile does not have a confirmed USDOT match. Not matched is not a finding about the business.',
    href,
    hrefLabel: href ? 'Official record' : null,
  };
}

function hhgAuthority(
  company: Pick<Company, 'authorityActive' | 'entityType' | 'services' | 'serviceScope' | 'usdotNumber' | 'identifierIntegrity'>
): BeforeYouBookRow {
  const role = researchRole(company);
  const carrierSide = role === 'Carrier' || role === 'Carrier / Broker';
  const interstate = company.serviceScope !== 'intrastate';
  const href = officialRecordUrl(company);
  const current = company.authorityActive === true && carrierSide && interstate;
  let value = 'Unknown';
  let detail =
    'Interstate household-goods authority is not established on this profile. Unknown is not inactive.';
  if (current) {
    value = 'Current record';
    detail =
      'A current carrier operating-authority flag is stored. Open the official record before you treat it as household-goods authority.';
  } else if (company.authorityActive === false) {
    value = 'Confirm before booking';
    detail = 'Stored evidence does not show current operating authority.';
  } else if (company.authorityActive === true && role === 'Broker') {
    detail =
      'The stored authority flag is a broker record, not interstate household-goods carrier authority.';
  } else if (company.authorityActive === true && company.serviceScope === 'intrastate') {
    detail = 'This profile is marked in-state. Interstate household-goods authority is not established here.';
  }
  return {
    id: 'hhg-authority',
    label: 'Interstate household-goods authority',
    value,
    detail,
    href,
    hrefLabel: href ? 'Official record' : null,
  };
}

function roleRow(company: Pick<Company, 'entityType' | 'services' | 'usdotNumber' | 'identifierIntegrity'>): BeforeYouBookRow {
  const role: ResearchRole = researchRole(company);
  const href = officialRecordUrl(company);
  return {
    id: 'business-role',
    label: 'Business role',
    value: role,
    detail:
      role === 'Unknown'
        ? 'Unknown is not the same as broker or unlicensed.'
        : 'Role is a business-model fact from the stored record. It is not a quality judgment.',
    href,
    hrefLabel: href ? 'Official record' : null,
  };
}

function insuranceRow(company: Pick<Company, 'usdotNumber' | 'identifierIntegrity'>): BeforeYouBookRow {
  const href = officialRecordUrl(company);
  return {
    id: 'insurance',
    label: 'Insurance on file',
    value: 'Needs confirmation',
    detail: 'An insurance filing is not stored on this profile. Confirm it on the official record.',
    href,
    hrefLabel: href ? 'Official record' : null,
  };
}

function complaintsRow(
  company: Pick<Company, 'fmcsaComplaints' | 'usdotNumber' | 'fmcsaLastChecked' | 'powerUnits' | 'identifierIntegrity'>
): BeforeYouBookRow {
  const evidence = getComplaintEvidence(company);
  const href = officialRecordUrl(company);
  const fleet =
    typeof company.powerUnits === 'number' && company.powerUnits > 0
      ? ` Fleet size on the stored census: ${company.powerUnits.toLocaleString()} power units. Not a rate.`
      : ' Fleet size is not on this record.';
  if (evidence.status === 'no_record') {
    return {
      id: 'complaints',
      label: 'Complaints (24-month or available period)',
      value: 'Unknown',
      detail: 'No FMCSA complaint count is stored for an available period. Unknown is not zero.',
      href,
      hrefLabel: href ? 'Official record' : null,
    };
  }
  return {
    id: 'complaints',
    label: 'Complaints (24-month or available period)',
    value: String(evidence.complaints),
    detail: `Available period: 12-month FMCSA complaint count.${fleet}`,
    href,
    hrefLabel: href ? 'Official record' : null,
  };
}

function freshnessRow(company: Pick<Company, 'fmcsaLastChecked'>): BeforeYouBookRow {
  const refresh = formatObservedRefresh(company.fmcsaLastChecked);
  return {
    id: 'freshness',
    label: 'Data freshness',
    value: refresh ?? 'Refresh date unavailable',
    detail: refresh
      ? 'This is the latest FMCSA refresh observed by Move Trust Hub. It is not a quality finding.'
      : 'No FMCSA refresh date is stored on this profile.',
    href: null,
    hrefLabel: null,
  };
}

export function buildBeforeYouBook(company: Company): BeforeYouBookModel {
  return {
    title: BEFORE_YOU_BOOK_TITLE,
    subtitle: BEFORE_YOU_BOOK_SUBTITLE,
    rows: [
      usdotIdentity(company),
      hhgAuthority(company),
      roleRow(company),
      insuranceRow(company),
      complaintsRow(company),
      freshnessRow(company),
    ],
  };
}

/** Internal lookup for the matched USDOT. Not a substitute for the official record. */
export function beforeYouBookVerifyHref(company: Pick<Company, 'usdotNumber'>): string | null {
  const usdot = normalizeUsdot(company.usdotNumber);
  if (!usdot || usdot === '0') return null;
  return buildVerifyDotHref(`DOT ${usdot}`, {
    type: 'DOT',
    value: usdot,
    display: `DOT ${usdot}`,
  });
}
