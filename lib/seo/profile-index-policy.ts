/**
 * One index rule for /companies/{slug} and the profile sitemap.
 * The founder sets the two constants below at GO. Defaults index household-goods
 * brokers and keep out-of-service records out of the index.
 */

import type { Company } from '@/types';
import {
  householdGoodsEvidence,
  isDefaultActiveAuthorityCarrier,
  isOutOfServiceOrInactive,
  type HouseholdGoodsEvidence,
} from '@/lib/home/rank-movers-for-route';
import { resolveRegulatoryEvidenceFromCompany } from '@/lib/fmcsa/regulatory-evidence';
import { shopperBrandFor } from '@/lib/companies/shopper-brand';
import { isSeoIndexableCompany } from '@/lib/provider/publication';
import { projectCompanyAssociation } from '@/lib/fmcsa/association-integrity';
import { isSitemapExcludedHoldProfile } from '@/lib/seo/sitemap-hold-profiles';
import { shouldRenderFloridaStateWaveChrome } from '@/lib/state-hhg/fl/wave-1';

/** Index active household-goods brokers (group B). Founder decides at GO. */
export const INDEX_HHG_BROKERS = true;

/** Index out-of-service or inactive USDOT records when they would otherwise be A or B. */
export const INDEX_OUT_OF_SERVICE = false;

export type ProfileIndexGroup = 'A' | 'B' | 'C';

export type ProfileIndexDecision = {
  index: boolean;
  group: ProfileIndexGroup;
  reason: string;
};

export type ProfileIndexFlags = {
  indexHhgBrokers?: boolean;
  indexOutOfService?: boolean;
};

type IndexRole = 'Carrier' | 'Broker' | 'Carrier / Broker' | 'Unknown';

/**
 * Same role rules as researchRole. Inlined so this module does not import
 * research-profile (that file's SEO text calls back into this policy).
 */
function profileResearchRole(company: Company): IndexRole {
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

const PROVEN_SHORTLIST_EVIDENCE = new Set<HouseholdGoodsEvidence>([
  'safer_hhg_audit',
  'fmcsa_cargo',
  'reviewed_safer',
  'state_listed_local',
  'county_assignment',
]);

function flagsOf(flags?: ProfileIndexFlags): { indexHhgBrokers: boolean; indexOutOfService: boolean } {
  return {
    indexHhgBrokers: flags?.indexHhgBrokers ?? INDEX_HHG_BROKERS,
    indexOutOfService: flags?.indexOutOfService ?? INDEX_OUT_OF_SERVICE,
  };
}

function hasDatedFmcsaCheck(company: Company): boolean {
  return Boolean(company.fmcsaLastChecked?.trim() || company.saferHhgAuditLookedUpAt?.trim());
}

function isActiveAuthorityCode(code: unknown): boolean {
  const normalized = String(code ?? '').trim().toUpperCase();
  return normalized === 'A' || normalized === 'ACTIVE';
}

/** An audit is on file and it names a company that is not a household-goods mover. */
const AUDIT_NON_MOVER_C = new Set([
  'general_freight_only',
  'hhg_freight_forwarder',
  'not_authorized_or_oos',
  'unknown_inactive_record',
  'unclassified',
  'unverified',
]);

const CONFIRMED_HHG_EVIDENCE = new Set<HouseholdGoodsEvidence>([
  'safer_hhg_audit',
  'reviewed_safer',
  'fmcsa_cargo',
]);

function auditCategory(company: Company): string | null {
  const category = company.saferHhgAuditCategory;
  if (category == null) return null;
  const trimmed = String(category).trim();
  return trimmed || null;
}

function storedCarrierSide(company: Company): boolean {
  const entity = String(company.entityType ?? '');
  if (/carrier/i.test(entity)) return true;
  return (company.services ?? []).some((service) => /carrier/i.test(String(service)));
}

function hasActiveUsdot(company: Company, indexOutOfService: boolean): boolean {
  const digits = String(company.usdotNumber ?? '').replace(/\D+/g, '').replace(/^0+/, '');
  if (!digits) return false;
  if (!indexOutOfService && isOutOfServiceOrInactive(company)) return false;
  return true;
}

/**
 * FMCSA's own listing, not the stored entity column. The stored column can say
 * Carrier while the census or authority flags say broker.
 */
function fmcsaListsAsBroker(company: Company): 'broker' | 'carrier_broker' | null {
  const role = profileResearchRole(company);
  if (role === 'Broker') return 'broker';
  if (role === 'Carrier / Broker') return 'carrier_broker';
  const raw = company.fmcsaRaw;
  if (!raw) return null;
  const censusRecord =
    raw.censusTypeId && typeof raw.censusTypeId === 'object'
      ? (raw.censusTypeId as Record<string, unknown>)
      : null;
  const census = String(
    censusRecord?.censusTypeDesc ??
      censusRecord?.censusType ??
      raw.entityType ??
      raw.entity_type ??
      '',
  ).trim();
  if (/carrier\s*\/\s*broker/i.test(census)) return 'carrier_broker';
  if (/^broker$/i.test(census)) return 'broker';
  return null;
}

/**
 * Evidence the Move Plan shortlist already uses. County membership is not invented:
 * a slug is treated as a county assignment only when this row stores coverage counties.
 */
export function profileHouseholdGoodsEvidence(
  company: Company,
  flags?: ProfileIndexFlags,
): HouseholdGoodsEvidence | null {
  const { indexOutOfService } = flagsOf(flags);
  const subject =
    indexOutOfService && isOutOfServiceOrInactive(company)
      ? { ...company, outOfService: false, usdotStatus: 'ACTIVE' as const }
      : company;
  const interstate = householdGoodsEvidence(subject, { interstate: true });
  if (interstate) return interstate;
  const counties = subject.coverageCounties?.length ?? 0;
  return householdGoodsEvidence(subject, {
    interstate: false,
    localSlugs: counties > 0 ? new Set([subject.slug]) : undefined,
  });
}

function shortlistWouldConfirm(company: Company, flags?: ProfileIndexFlags): HouseholdGoodsEvidence | 'active_authority_carrier' | null {
  const { indexOutOfService } = flagsOf(flags);
  const subject =
    indexOutOfService && isOutOfServiceOrInactive(company)
      ? { ...company, outOfService: false, usdotStatus: 'ACTIVE' as const }
      : company;
  const evidence = profileHouseholdGoodsEvidence(company, flags);
  if (evidence && PROVEN_SHORTLIST_EVIDENCE.has(evidence)) return evidence;
  if (isDefaultActiveAuthorityCarrier(subject)) return evidence ?? 'active_authority_carrier';
  return null;
}

/**
 * Active broker authority. A pure broker with current authority and no inactive
 * broker code counts: many rows store that on authority_active, not a second flag.
 * Carrier/broker needs the broker authority code, because authority_active can
 * be the carrier side only.
 */
function brokerAuthorityIsActive(company: Company, listed: 'broker' | 'carrier_broker'): boolean {
  const raw = company.fmcsaRaw;
  if (
    raw &&
    (isActiveAuthorityCode(raw.brokerAuthorityStatus) || isActiveAuthorityCode(raw.brokerAuthority))
  ) {
    return true;
  }
  if (listed !== 'broker' || company.authorityActive !== true) return false;
  if (!raw) return true;
  const status = String(raw.brokerAuthorityStatus ?? raw.brokerAuthority ?? '').trim();
  if (!status) return true;
  return isActiveAuthorityCode(status);
}

function decide(group: ProfileIndexGroup, reason: string): ProfileIndexDecision {
  return { index: group === 'A' || group === 'B', group, reason };
}

/**
 * Group A: household goods is confirmed, or the active-authority carrier default
 * when no audit is on file. Group B: FMCSA lists the company as a broker.
 * After the SAFER backfill, broker_hhg_only is B and every other non-mover
 * audit category is C. Until a row has an audit, an active broker with an
 * active USDOT is B without a household-goods confirmation. A broker is never A.
 * Group C: noindex,follow. The page still loads.
 */
export function profileIndexDecision(
  company: Company,
  flags?: ProfileIndexFlags,
): ProfileIndexDecision {
  const { indexHhgBrokers, indexOutOfService } = flagsOf(flags);

  if (isSitemapExcludedHoldProfile(company.slug)) {
    return decide('C', 'hold_profile');
  }
  if (
    shouldRenderFloridaStateWaveChrome({
      id: company.id,
      publicationState: company.publicationState,
    })
  ) {
    return decide('C', 'florida_state_wave');
  }
  if (!isSeoIndexableCompany(company)) {
    return decide('C', company.indexable === false ? 'indexable_false' : 'publication_blocked');
  }

  const category = auditCategory(company);
  if (category && AUDIT_NON_MOVER_C.has(category)) {
    return decide(
      'C',
      category === 'unverified' ? 'safer_audit_other_usdot' : `safer_audit:${category}`,
    );
  }
  if (!indexOutOfService && isOutOfServiceOrInactive(company)) {
    return decide('C', 'out_of_service_or_inactive');
  }
  if (!hasDatedFmcsaCheck(company)) {
    return decide('C', 'missing_fmcsa_check');
  }

  // The audit names a household-goods broker. Stored entity type does not matter.
  if (category === 'broker_hhg_only') {
    if (!hasActiveUsdot(company, indexOutOfService)) return decide('C', 'broker_usdot_inactive');
    if (!indexHhgBrokers) return decide('C', 'brokers_disabled');
    return decide('B', 'hhg_broker');
  }

  const listed = fmcsaListsAsBroker(company);
  // No audit yet: active brokers are B. Confirmed household goods on a carrier
  // record stays A. A stored Carrier column alone must not put a broker in A.
  if (!category && listed && brokerAuthorityIsActive(company, listed) && hasActiveUsdot(company, indexOutOfService)) {
    const evidence = profileHouseholdGoodsEvidence(company, flags);
    if (evidence && CONFIRMED_HHG_EVIDENCE.has(evidence) && storedCarrierSide(company)) {
      return decide('A', `shortlist:${evidence}`);
    }
    if (!indexHhgBrokers) return decide('C', 'brokers_disabled');
    return decide('B', 'active_broker');
  }
  // A pure broker is never a household-goods mover in group A.
  if (listed === 'broker' && category !== 'authorized_hhg_mover') {
    return decide('C', 'broker_not_group_a');
  }

  if (profileResearchRole(company) === 'Unknown') {
    return decide('C', 'unknown_role');
  }

  const confirmed = shortlistWouldConfirm(company, flags);
  if (confirmed) {
    return decide('A', `shortlist:${confirmed}`);
  }

  return decide('C', 'not_confirmed_hhg');
}

/**
 * Index decision for a profile page, on the same basis as the profile sitemap: the published
 * database record's own facts (association-projected, as the sitemap reads it). Seed or
 * snapshot catalog fields merged onto a profile for display never make it indexable, and a
 * profile with no published record is not indexed (MOVE-GOOGLE-SEO-RECOVERY-001).
 */
export function profileIndexDecisionForPublishedRecord(
  record: Company | null | undefined,
  flags?: ProfileIndexFlags,
): ProfileIndexDecision {
  if (!record) return decide('C', 'no_published_record');
  return profileIndexDecision(projectCompanyAssociation(record), flags);
}

/** Canonical /companies slug. Brand aliases redirect, so the sitemap lists the brand once. */
export function canonicalProfileSlug(
  company: Pick<Company, 'slug' | 'usdotNumber'> & Partial<Pick<Company, 'name' | 'fmcsaLegalName'>>,
): string {
  return shopperBrandFor(company)?.slug || (company.slug || '').trim();
}

/** Groups A and B only, one final URL per canonical slug. */
export function profileSitemapCompanies(
  companies: readonly Company[],
  flags?: ProfileIndexFlags,
): Company[] {
  const chosen = new Map<string, Company>();
  for (const company of companies) {
    if (isSitemapExcludedHoldProfile(company.slug)) continue;
    const decision = profileIndexDecision(company, flags);
    if (!decision.index) continue;
    const slug = canonicalProfileSlug(company);
    if (!slug || isSitemapExcludedHoldProfile(slug)) continue;
    const previous = chosen.get(slug);
    if (!previous || (company.lastUpdated || '') > (previous.lastUpdated || '')) {
      chosen.set(slug, { ...company, slug });
    }
  }
  return [...chosen.values()];
}
