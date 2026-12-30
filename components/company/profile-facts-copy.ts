import { storedAuthorityActive } from '@/lib/fmcsa/interstate-authority';
import type { Company } from '@/types';
import { fmcsaRawBelongsToCanonicalUsdot } from '@/lib/companies/public-display-name';
import {
  householdGoodsCargoListedFromRaw,
  SAFER_HHG_AUDIT_UNVERIFIED,
  saferHhgAuditFromRaw,
} from '@/lib/fmcsa/household-goods-cargo';
import { resolveRegulatoryEvidenceFromCompany } from '@/lib/fmcsa/regulatory-evidence';
import { profileIndexDecision } from '@/lib/seo/profile-index-policy';
import { getComplaintEvidence } from '@/lib/trust/profile-metrics';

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

/**
 * Rebuilds the HHG evidence payload from the peer select aliases.
 * Lives on Company.fmcsaRaw (camelCase). Never writes companies.fmcsa_raw.
 */
function peerEvidencePayload(row: Record<string, unknown>): Record<string, unknown> | null {
  const payload: Record<string, unknown> = {};
  if (row.audit && typeof row.audit === 'object' && !Array.isArray(row.audit)) {
    payload._safer_hhg_audit = row.audit;
  }
  if (row.cargo != null) {
    payload._supplemental = { cargoCarried: row.cargo };
  }
  if (typeof row.broker_status === 'string' && row.broker_status.trim()) {
    payload.brokerAuthorityStatus = row.broker_status;
  }
  if (typeof row.broker_authority === 'string' && row.broker_authority.trim()) {
    payload.brokerAuthority = row.broker_authority;
  }
  return Object.keys(payload).length ? payload : null;
}

/**
 * Classify one peer select row with the same household-goods index contract as
 * the profile. Another USDOT's audit is unverified. Missing checks stay group C.
 */
export function profilePeerFromSelectRow(row: Record<string, unknown>): ProfilePeer | null {
  const slug = typeof row.slug === 'string' ? row.slug.trim() : '';
  const name = typeof row.name === 'string' ? row.name.trim() : '';
  if (!slug || !name) return null;

  const usdot = typeof row.usdot_number === 'string' ? row.usdot_number : '';
  const payload = peerEvidencePayload(row);
  const rawMatchesCanonical = fmcsaRawBelongsToCanonicalUsdot(payload, usdot);
  const usable = rawMatchesCanonical ? payload : null;
  const audit = saferHhgAuditFromRaw(payload, usdot);
  const saferHhgAuditCategory =
    audit && !audit.usdot && !rawMatchesCanonical
      ? SAFER_HHG_AUDIT_UNVERIFIED
      : (audit?.category ?? null);

  const company = {
    id: String(row.id ?? ''),
    slug,
    name,
    usdotNumber: usdot,
    mcNumber: typeof row.mc_number === 'string' ? row.mc_number : '',
    fmcsaLegalName: typeof row.fmcsa_legal_name === 'string' ? row.fmcsa_legal_name : null,
    headquarters: typeof row.headquarters === 'string' ? row.headquarters : '',
    entityType: typeof row.entity_type === 'string' ? row.entity_type : '',
    services: Array.isArray(row.services) ? (row.services as string[]) : [],
    // The stored flag counts only through the matched FMCSA record (interstate-authority.ts).
    authorityActive: storedAuthorityActive(row),
    outOfService: Boolean(row.out_of_service),
    fmcsaLastChecked: typeof row.fmcsa_last_checked === 'string' ? row.fmcsa_last_checked : null,
    publicationState:
      typeof row.publication_state === 'string'
        ? (row.publication_state as Company['publicationState'])
        : null,
    indexable: typeof row.indexable === 'boolean' ? row.indexable : null,
    serviceScope:
      row.service_scope === 'intrastate' || row.service_scope === 'interstate'
        ? row.service_scope
        : null,
    coverageCounties: Array.isArray(row.coverage_counties)
      ? (row.coverage_counties as Company['coverageCounties'])
      : [],
    fmcsaRaw: usable as Company['fmcsaRaw'],
    householdGoodsCargoListed: householdGoodsCargoListedFromRaw(usable),
    saferHhgAuditCategory,
    saferHhgAuditOutOfService: audit?.outOfService === true,
    saferHhgAuditLookedUpAt: audit?.lookedUpAt ?? audit?.saferDataAsOf ?? null,
  } as Company;

  try {
    return { name, slug, group: profileIndexDecision(company).group };
  } catch {
    return null;
  }
}
