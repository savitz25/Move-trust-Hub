import type { Company } from '@/types';
import { resolveRegulatoryEvidenceFromCompany } from '@/lib/fmcsa/regulatory-evidence';

export type ResearchRole = 'Carrier' | 'Broker' | 'Carrier / Broker' | 'Unknown';
export type AuthorityLabel =
  | 'Current authority recorded'
  | 'Authority not current in stored evidence'
  | 'Authority status unknown';

export function namesDiffer(company: Pick<Company, 'name' | 'fmcsaLegalName'>): boolean {
  const display = (company.name ?? '').trim();
  const legal = (company.fmcsaLegalName ?? '').trim();
  if (!display || !legal) return false;
  return display.toLowerCase() !== legal.toLowerCase();
}

export function researchRole(
  company: Pick<Company, 'entityType' | 'services'> &
    Partial<Pick<Company, 'usdotNumber' | 'fmcsaRaw' | 'mcNumber' | 'serviceScope' | 'authorityActive'>>,
): ResearchRole {
  if (company.usdotNumber || company.fmcsaRaw) {
    return resolveRegulatoryEvidenceFromCompany(company).role;
  }
  const entity = (company.entityType ?? '').trim();
  if (/carrier\s*\/\s*broker/i.test(entity) || entity.toLowerCase() === 'carrier/broker') {
    return 'Carrier / Broker';
  }
  if (/^broker$/i.test(entity)) return 'Broker';
  if (/^carrier$/i.test(entity)) return 'Carrier';
  const services = Array.isArray(company.services) ? company.services : [];
  if (services.includes('Carrier / Broker')) return 'Carrier / Broker';
  if (services.includes('Broker') && services.includes('Carrier')) return 'Carrier / Broker';
  if (services.includes('Broker') && !services.includes('Carrier')) return 'Broker';
  if (services.includes('Carrier')) return 'Carrier';
  return 'Unknown';
}

export function roleExplanation(role: ResearchRole): string {
  switch (role) {
    case 'Carrier':
      return 'A carrier actually transports household goods under its own authority. This is a business-model fact, not a quality ranking.';
    case 'Broker':
      return 'A broker arranges transportation but does not itself transport under carrier authority. Broker is not worse than carrier.';
    case 'Carrier / Broker':
      return 'Evidence indicates both carrier and broker roles. Confirm in writing who will haul the shipment. Dual role is not a recommendation.';
    default:
      return 'MoveTrustHub has not established the role confidently from the current evidence. Unknown is not the same as broker, inactive, or unlicensed.';
  }
}

export function authorityLabel(
  company: Pick<Company, 'authorityActive'> &
    Partial<Pick<Company, 'usdotNumber' | 'fmcsaRaw' | 'outOfService' | 'fmcsaLastChecked'>>,
): AuthorityLabel {
  if (company.usdotNumber || company.fmcsaRaw) {
    const evidence = resolveRegulatoryEvidenceFromCompany(company);
    if (evidence.authorityActive === true) return 'Current authority recorded';
    if (evidence.authorityActive === false) return 'Authority not current in stored evidence';
    return 'Authority status unknown';
  }
  if (company.authorityActive === true) return 'Current authority recorded';
  if (company.authorityActive === false) return 'Authority not current in stored evidence';
  return 'Authority status unknown';
}

export function formatObservedRefresh(iso: string | null | undefined): string | null {
  if (!iso?.trim()) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Brand suffix added by the document-title helper. Dropped first when a title is long. */
const BRAND_SUFFIX = ' | Move Trust Hub';
/**
 * The old cap was 65 characters and it cut the company name. The cap now covers
 * that page title plus the brand suffix. Past the cap, drop the brand, then
 * " · USDOT {n}", then the role phrase. The name stays whole.
 */
const PROFILE_DOCUMENT_TITLE_LIMIT = 65 + BRAND_SUFFIX.length;

const CONFIRMED_HHG_EVIDENCE = new Set([
  'safer_hhg_audit',
  'reviewed_safer',
  'fmcsa_cargo',
]);

const UNCONFIRMED_EVIDENCE = new Set([
  'active_operating_authority',
  'county_assignment',
  'state_listed_local',
]);

type ProfileSeoCompany = Pick<Company, 'name' | 'usdotNumber'> &
  Partial<
    Pick<
      Company,
      | 'entityType'
      | 'services'
      | 'fmcsaRaw'
      | 'mcNumber'
      | 'serviceScope'
      | 'authorityActive'
      | 'fmcsaLegalName'
      | 'fmcsaSafetyRating'
      | 'fmcsaLastChecked'
      | 'saferHhgAuditLookedUpAt'
      | 'saferHhgAuditCategory'
      | 'householdGoodsCargoListed'
      | 'reviewCount'
      | 'outOfService'
      | 'usdotStatus'
      | 'slug'
      | 'coverageCounties'
      | 'id'
    >
  >;

type ProfileTitleGroup = 'A' | 'B' | 'C';

/**
 * "Licensed", "Mover" as a role, and "household-goods" are used only when
 * household goods is confirmed. "Broker, Not a Mover" is the broker phrase.
 */
function profileTitleParts(
  company: ProfileSeoCompany,
  evidence: string | null,
  group: ProfileTitleGroup | undefined,
): { phrase: string; usdotAfterRole: boolean } {
  const role = researchRole(company);
  const confirmed = CONFIRMED_HHG_EVIDENCE.has(evidence ?? '');
  if (group === 'C') return { phrase: 'FMCSA Record', usdotAfterRole: false };
  if (group === 'B' || (role === 'Broker' && !(group === 'A' && confirmed))) {
    return { phrase: 'Broker, Not a Mover', usdotAfterRole: true };
  }
  if (confirmed && role === 'Carrier / Broker') {
    return { phrase: 'Mover and Broker', usdotAfterRole: true };
  }
  if (confirmed && (role === 'Carrier' || group === 'A')) {
    return { phrase: 'Licensed Interstate Mover', usdotAfterRole: true };
  }
  if (UNCONFIRMED_EVIDENCE.has(evidence ?? '') || group === 'A') {
    return { phrase: 'License & FMCSA Record', usdotAfterRole: false };
  }
  return { phrase: 'FMCSA Record', usdotAfterRole: false };
}

function fitProfileDocumentTitle(
  name: string,
  phrase: string,
  usdot: string,
  usdotAfterRole: boolean,
): string {
  const withUsdot = !usdot
    ? `${name}: ${phrase}`
    : usdotAfterRole
      ? `${name}: ${phrase} · USDOT ${usdot}`
      : `${name} · USDOT ${usdot}: ${phrase}`;
  const branded = `${withUsdot}${BRAND_SUFFIX}`;
  if (branded.length <= PROFILE_DOCUMENT_TITLE_LIMIT) return branded;
  if (withUsdot.length <= PROFILE_DOCUMENT_TITLE_LIMIT) return withUsdot;
  const noUsdot = `${name}: ${phrase}`;
  if (noUsdot.length <= PROFILE_DOCUMENT_TITLE_LIMIT) return noUsdot;
  return name;
}

export function profileSeoTitle(
  company: ProfileSeoCompany,
  evidence: string | null = null,
  group?: ProfileTitleGroup,
): string {
  const name = (company.name || 'Moving company').replace(/\s+/g, ' ').trim() || 'Moving company';
  const usdot = company.usdotNumber?.trim() ?? '';
  const parts = profileTitleParts(company, evidence, group);
  return fitProfileDocumentTitle(name, parts.phrase, usdot, parts.usdotAfterRole);
}

function formatRecordChecked(iso: string | null | undefined): string | null {
  if (!iso?.trim()) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function householdGoodsBrokerText(company: ProfileSeoCompany): boolean {
  if (company.saferHhgAuditCategory === 'broker_hhg_only') return true;
  if (company.householdGoodsCargoListed === true) return true;
  const text = [company.entityType, ...(company.services ?? [])].filter(Boolean).join(' ');
  return /\bhhg\b|household\s*goods/i.test(text) && /broker/i.test(text);
}

/** `evidence` is profileHouseholdGoodsEvidence. This file does not import the shortlist ranker. */
export function profileSeoDescription(
  company: ProfileSeoCompany,
  evidence: string | null = null,
): string {
  const name = (company.name || 'This company').replace(/\s+/g, ' ').trim();
  const role = researchRole(company);
  const hhgCarrier =
    evidence === 'safer_hhg_audit' || evidence === 'fmcsa_cargo' || evidence === 'reviewed_safer';
  // Unknown authority is not active authority. It reads as not confirmed.
  const authority =
    company.authorityActive === true
      ? 'with active authority'
      : company.authorityActive === false
        ? 'without active authority'
        : 'with current authority not confirmed on this record';

  let sentence: string;
  if (hhgCarrier && (role === 'Carrier' || role === 'Carrier / Broker')) {
    sentence =
      role === 'Carrier / Broker'
        ? `FMCSA lists ${name} as a household-goods carrier that also arranges moves, ${authority}.`
        : `FMCSA lists ${name} as a household-goods carrier ${authority}.`;
  } else if (role === 'Carrier / Broker') {
    sentence = `FMCSA lists ${name} as a mover and a broker. Household-goods authority is not confirmed on this record.`;
  } else if (role === 'Broker') {
    sentence = householdGoodsBrokerText(company)
      ? `FMCSA lists ${name} as a household-goods broker, not a mover.`
      : `FMCSA lists ${name} as a broker, not a mover.`;
  } else if (evidence === 'state_listed_local') {
    sentence = `${name} is on file as an in-state mover. Household-goods authority is not confirmed on this record.`;
  } else if (role === 'Carrier') {
    sentence = `FMCSA lists ${name} as a carrier. Household-goods authority is not confirmed on this record.`;
  } else {
    sentence = `${name} is listed for research. A household-goods role is not confirmed on this record.`;
  }

  const rating = company.fmcsaSafetyRating;
  const ratingSentence =
    rating === 'Satisfactory' || rating === 'Conditional' || rating === 'Unsatisfactory' || rating === 'Not Rated'
      ? ` Safety rating: ${rating}.`
      : '';
  const checked = formatRecordChecked(company.fmcsaLastChecked) ?? formatRecordChecked(company.saferHhgAuditLookedUpAt);
  const checkedSentence = checked ? ` Record checked ${checked}.` : '';
  return `${sentence}${ratingSentence}${checkedSentence} You decide.`;
}

export type EvidenceStatus = 'Available' | 'Partial' | 'Not currently available';

export function evidenceSummary(company: Company): Array<{ label: string; status: EvidenceStatus }> {
  const role = researchRole(company);
  return [
    {
      label: 'FMCSA identity',
      status: company.usdotNumber?.trim() || company.mcNumber?.trim() ? 'Available' : 'Not currently available',
    },
    {
      label: 'Regulatory role',
      status: role === 'Unknown' ? 'Not currently available' : 'Available',
    },
    {
      label: 'Authority flag',
      status: company.authorityActive === true || company.authorityActive === false ? 'Available' : 'Not currently available',
    },
    {
      label: 'Headquarters evidence',
      status: company.headquarters?.trim() ? 'Available' : 'Not currently available',
    },
    {
      label: 'Review evidence',
      status: (company.reviewCount ?? 0) > 0 ? 'Partial' : 'Not currently available',
    },
  ];
}

export const RESEARCH_LIMITATIONS = [
  'FMCSA authority status is a regulatory record. It is not a MoveTrustHub endorsement, safety finding or recommendation.',
  'Headquarters is address evidence, not service territory. A company is not shown as serving a city merely because it is headquartered there.',
  'No complaint evidence on this page does not mean no complaints exist.',
  'No inspection evidence does not mean no inspections exist, and does not mean the company is safe.',
  'Consumer reviews are not regulator evidence.',
  'Listed services may be company-supplied categories, not regulatory claims.',
  'Records can change after the latest observed FMCSA refresh.',
  'A recent refresh does not mean safer, better, or recommended. An older or missing refresh does not mean inactive, unsafe, or misconduct.',
  'Carrier is not better than broker. Dual role is not a recommendation.',
] as const;
