import type { Company } from '@/types';
import { getComplaintEvidence } from '@/lib/trust/profile-metrics';
import { resolveRegulatoryEvidenceFromCompany } from '@/lib/fmcsa/regulatory-evidence';

/**
 * Same household-goods confirmation the profile title uses.
 * Confirmed carrier evidence is safer_hhg_audit, reviewed_safer, or fmcsa_cargo.
 * Broker household-goods text is the narrower rule from profileSeoDescription.
 */
export type ProfileFactsGroup = 'A' | 'B' | 'C';

const CONFIRMED_HHG_EVIDENCE = new Set([
  'safer_hhg_audit',
  'reviewed_safer',
  'fmcsa_cargo',
]);

export type ProfileFactsModel = {
  paragraph: string;
  schemaDescription: string;
  usdot: string | null;
  mc: string | null;
  safetyRating: string;
  insuranceOnFile: boolean;
  /** Example: "liability $750,000 · cargo $5,000". Null when no filing amounts are stored. */
  insuranceAmounts: string | null;
  /** Null when no real FMCSA count is stored. Zero is a real count. */
  complaintCount: number | null;
  recordChecked: string | null;
  saferUrl: string | null;
};

type FactsCompany = Pick<
  Company,
  | 'name'
  | 'entityType'
  | 'services'
  | 'saferHhgAuditCategory'
  | 'householdGoodsCargoListed'
  | 'usdotNumber'
  | 'mcNumber'
  | 'fmcsaRaw'
  | 'fmcsaSafetyRating'
  | 'fmcsaComplaints'
  | 'fmcsaComplaintsRecorded'
  | 'fmcsaLastChecked'
  | 'complaintEvidence'
  | 'authorityActive'
  | 'outOfService'
  | 'serviceScope'
>;

function cleanName(name: string | null | undefined): string {
  return (name || 'This company').replace(/\s+/g, ' ').trim() || 'This company';
}

export function householdGoodsBrokerConfirmed(
  company: Pick<FactsCompany, 'saferHhgAuditCategory' | 'householdGoodsCargoListed' | 'entityType' | 'services'>
): boolean {
  if (company.saferHhgAuditCategory === 'broker_hhg_only') return true;
  if (company.householdGoodsCargoListed === true) return true;
  const text = [company.entityType, ...(company.services ?? [])].filter(Boolean).join(' ');
  return /\bhhg\b|household\s*goods/i.test(text) && /broker/i.test(text);
}

function authorityClause(active: boolean | null | undefined): string {
  if (active === true) return ' with active FMCSA authority';
  if (active === false) return ' with inactive FMCSA authority';
  return '';
}

/**
 * One plain sentence for the top of the profile and for schema.
 * Group C makes no authority claim and does not say household-goods.
 */
export function profileFactsSentences(
  company: Pick<
    FactsCompany,
    'name' | 'entityType' | 'services' | 'saferHhgAuditCategory' | 'householdGoodsCargoListed'
  >,
  role: 'Carrier' | 'Broker' | 'Carrier / Broker' | 'Unknown',
  householdGoodsEvidence: string | null,
  group: ProfileFactsGroup,
  authorityActive: boolean | null | undefined
): { paragraph: string; schemaDescription: string } {
  const name = cleanName(company.name);
  if (group === 'C') {
    const schemaDescription = `${name} research profile on Move Trust Hub.`;
    return {
      paragraph: `${name} is listed for research. You decide.`,
      schemaDescription,
    };
  }

  const hhgCarrier = householdGoodsEvidence != null && CONFIRMED_HHG_EVIDENCE.has(householdGoodsEvidence);
  const hhgBroker = householdGoodsBrokerConfirmed(company);
  const authority = authorityClause(authorityActive);

  let sentence: string;
  if (hhgCarrier && role === 'Carrier / Broker') {
    sentence = `${name} is a household-goods carrier and broker${authority}.`;
  } else if (hhgCarrier && role === 'Carrier') {
    sentence = `${name} is a household-goods carrier${authority}.`;
  } else if (role === 'Broker') {
    sentence = hhgBroker
      ? `${name} is a household-goods broker${authority}.`
      : `${name} is a broker${authority}.`;
  } else if (role === 'Carrier / Broker') {
    sentence = `${name} is a carrier and broker${authority}. Household-goods authority is not confirmed on this record.`;
  } else if (role === 'Carrier') {
    sentence = `${name} is a carrier${authority}. Household-goods authority is not confirmed on this record.`;
  } else {
    sentence = `${name} is listed for research. Household-goods authority is not confirmed on this record.`;
  }

  return {
    paragraph: `${sentence} You decide.`,
    schemaDescription: sentence,
  };
}

export function buildProfileFactsModel(input: {
  company: FactsCompany;
  householdGoodsEvidence: string | null;
  group: ProfileFactsGroup;
}): ProfileFactsModel {
  const evidence = resolveRegulatoryEvidenceFromCompany(input.company as Company);
  const sentences = profileFactsSentences(
    input.company,
    evidence.role,
    input.householdGoodsEvidence,
    input.group,
    evidence.authorityActive
  );
  const complaints = getComplaintEvidence(input.company as Company);
  const insuranceAmounts =
    evidence.insuranceFilings.length > 0
      ? evidence.insuranceFilings
          .map((filing) => {
            const kind = filing.kind === 'bipd' ? 'liability' : filing.kind;
            return `${kind} ${filing.onFile}`;
          })
          .join(' · ')
      : null;
  return {
    paragraph: sentences.paragraph,
    schemaDescription: sentences.schemaDescription,
    usdot: evidence.usdot,
    mc: evidence.mcFormatted,
    safetyRating: evidence.safetyRating,
    insuranceOnFile: evidence.insuranceStatus === 'on_file',
    insuranceAmounts,
    complaintCount: complaints.status === 'recorded' ? complaints.complaints : null,
    recordChecked: evidence.evidenceAsOfLabel,
    saferUrl: evidence.saferUrl,
  };
}

export type ProfilePeer = {
  name: string;
  slug: string;
  group: ProfileFactsGroup;
};

/** Group A only, A–Z by name. Never a quality order. */
export function selectProfilePeers(
  candidates: readonly ProfilePeer[],
  selfSlug: string,
  limit = 6
): ProfilePeer[] {
  return candidates
    .filter((peer) => peer.group === 'A' && peer.slug && peer.slug !== selfSlug && peer.name.trim())
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.slug.localeCompare(b.slug)
    )
    .slice(0, limit);
}
