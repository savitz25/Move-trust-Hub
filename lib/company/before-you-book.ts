import type { Company } from '@/types';
import { formatComplaintEvidenceLabel, getComplaintEvidence } from '@/lib/trust/profile-metrics';
import { assessLicense, buildFmcsaSaferUrl, normalizeUsdot } from '@/lib/trust/license-verification';
import { buildVerifyDotHref } from '@/lib/directory/verify-dot-link';
import { resolveRegulatoryEvidenceFromCompany } from '@/lib/fmcsa/regulatory-evidence';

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
  const href = officialRecordUrl(company);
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

function hhgAuthority(company: Company): BeforeYouBookRow {
  const evidence = resolveRegulatoryEvidenceFromCompany(company);
  const href = officialRecordUrl(company);
  return {
    id: 'hhg-authority',
    label: 'Interstate household-goods authority',
    value: evidence.interstateHhgAuthorityLabel,
    detail: evidence.interstateHhgAuthorityDetail,
    href,
    hrefLabel: href ? 'Official record' : null,
  };
}

function roleRow(company: Company): BeforeYouBookRow {
  const evidence = resolveRegulatoryEvidenceFromCompany(company);
  const href = officialRecordUrl(company);
  return {
    id: 'business-role',
    label: 'Business role',
    value: evidence.role,
    detail:
      evidence.role === 'Unknown'
        ? 'Unknown is not the same as broker or unlicensed.'
        : 'Role is a business-model fact from the stored record. It is not a quality judgment.',
    href,
    hrefLabel: href ? 'Official record' : null,
  };
}

function insuranceRow(company: Company): BeforeYouBookRow {
  const evidence = resolveRegulatoryEvidenceFromCompany(company);
  const href = officialRecordUrl(company);
  return {
    id: 'insurance',
    label: 'Insurance on file',
    value: evidence.insuranceLabel,
    detail: evidence.insuranceDetail,
    href,
    hrefLabel: href ? 'Official record' : null,
  };
}

function fleetSentence(powerUnits: number | null): string {
  if (typeof powerUnits !== 'number' || powerUnits <= 0) return '';
  return ` Fleet size on the stored census: ${powerUnits.toLocaleString()} power units. Not a rate.`;
}

function complaintsRow(company: Company): BeforeYouBookRow {
  const evidence = getComplaintEvidence(company);
  const regulatory = resolveRegulatoryEvidenceFromCompany(company);
  const href = officialRecordUrl(company);
  const fleet = fleetSentence(regulatory.powerUnits);
  if (evidence.status === 'no_record' || evidence.status === 'not_available') {
    return {
      id: 'complaints',
      label: 'Complaints (24-month or available period)',
      value: evidence.status === 'not_available' ? 'Not available' : 'Unknown',
      detail:
        evidence.status === 'not_available'
          ? `A verified FMCSA complaint count is not available. Not available is not zero.${fleet}`
          : 'No FMCSA complaint count is stored for an available period. Unknown is not zero.',
      href,
      hrefLabel: href ? 'Official record' : null,
    };
  }
  return {
    id: 'complaints',
    label: 'Complaints (24-month or available period)',
    value: String(evidence.complaints),
    detail: `${formatComplaintEvidenceLabel(evidence)} Available period: ${regulatory.complaintPeriodLabel}.${fleet || ' Fleet size is not on this record.'}`,
    href,
    hrefLabel: href ? 'Official record' : null,
  };
}

function freshnessRow(company: Company): BeforeYouBookRow {
  const evidence = resolveRegulatoryEvidenceFromCompany(company);
  const refresh = evidence.evidenceAsOfLabel;
  const censusGap =
    Boolean(normalizeUsdot(company.usdotNumber)) && evidence.censusOnFile === false
      ? ' Not in the stored record — check the official record.'
      : '';
  return {
    id: 'freshness',
    label: 'Data freshness',
    value: refresh ?? 'Refresh date unavailable',
    detail: refresh
      ? evidence.citeSnapshot
        ? `SAFER snapshot as of ${refresh}. This is an evidence date, not a quality finding.${censusGap}`
        : `This is the latest FMCSA refresh observed by Move Trust Hub. It is not a quality finding.${censusGap}`
      : `No FMCSA refresh date is stored on this profile.${censusGap}`,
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
