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

function activeBrokerAuthority(company: Company): boolean {
  const raw = company.fmcsaRaw;
  if (!raw) return false;
  return (
    isActiveAuthorityCode(raw.brokerAuthorityStatus) ||
    isActiveAuthorityCode(raw.brokerAuthority)
  );
}

function householdGoodsBrokerSignal(company: Company): boolean {
  if (company.saferHhgAuditCategory === 'broker_hhg_only') return true;
  if (company.householdGoodsCargoListed === true) return true;
  const rawEntity = company.fmcsaRaw
    ? String(company.fmcsaRaw.entityType ?? company.fmcsaRaw.entity_type ?? '')
    : '';
  const text = [company.entityType, ...(company.services ?? []), rawEntity].filter(Boolean).join(' ');
  return /\bhhg\b|household\s*goods/i.test(text) && /broker/i.test(text);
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

function isActiveHouseholdGoodsBroker(company: Company): boolean {
  if (company.authorityActive === false) return false;
  if (!householdGoodsBrokerSignal(company)) return false;
  const role = profileResearchRole(company);
  if (role === 'Broker') return true;
  if (role === 'Carrier / Broker') return activeBrokerAuthority(company);
  return false;
}

function decide(group: ProfileIndexGroup, reason: string): ProfileIndexDecision {
  return { index: group === 'A' || group === 'B', group, reason };
}

/**
 * Group A: a company the Move Plan shortlist would confirm (proven household-goods
 * evidence, or the active-authority carrier default). Group B: an active
 * household-goods broker. Group C: noindex,follow. The page still loads.
 * A known role and a dated FMCSA check are required before A or B.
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
  if (company.saferHhgAuditCategory === 'unverified') {
    return decide('C', 'safer_audit_other_usdot');
  }
  if (!indexOutOfService && isOutOfServiceOrInactive(company)) {
    return decide('C', 'out_of_service_or_inactive');
  }

  if (profileResearchRole(company) === 'Unknown') {
    return decide('C', 'unknown_role');
  }
  if (!hasDatedFmcsaCheck(company)) {
    return decide('C', 'missing_fmcsa_check');
  }

  const confirmed = shortlistWouldConfirm(company, flags);
  if (confirmed) {
    return decide('A', `shortlist:${confirmed}`);
  }

  if (isActiveHouseholdGoodsBroker(company)) {
    if (!indexHhgBrokers) return decide('C', 'brokers_disabled');
    return decide('B', 'hhg_broker');
  }

  return decide('C', 'not_confirmed_hhg');
}

/** Canonical /companies slug. Brand aliases redirect, so the sitemap lists the brand once. */
export function canonicalProfileSlug(company: Pick<Company, 'slug' | 'usdotNumber'>): string {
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
