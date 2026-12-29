import { omitStoredThirdPartyFields } from '@/lib/verification/stored-third-party-fields';
import type { Company } from '@/types';

type NamedCompany = Pick<Company, 'name'> & { id?: string; slug?: string };

/**
 * Fields allowed in browser JSON, RSC client props, and public APIs.
 * Raw FMCSA (`fmcsaRaw`) and EIN are never copied.
 */
export const PUBLIC_COMPANY_KEYS = [
  'id',
  'slug',
  'name',
  'logo',
  'shortDescription',
  'description',
  'foundedYear',
  'headquarters',
  'website',
  'physicalAddress',
  'phone',
  'serviceScope',
  'coverageCounties',
  'usdotNumber',
  'mcNumber',
  'fmcsaLegalName',
  'dbaName',
  'identifierIntegrity',
  'complaintEvidence',
  'fmcsaSafetyRating',
  'fmcsaComplaints',
  'fmcsaComplaintsRecorded',
  'fmcsaShipments',
  'fmcsaLastChecked',
  'authorityActive',
  'outOfService',
  'complaintsLast12m',
  'revocationDate',
  'entityType',
  'usdotStatus',
  'powerUnits',
  'householdGoodsCargoListed',
  'saferHhgAuditCategory',
  'saferHhgAuditOutOfService',
  'saferHhgAuditLookedUpAt',
  'coverageListed',
  'yearsInBusiness',
  'avgPricePerMove',
  'priceRange',
  'coverage',
  'services',
  'specialties',
  'isVerified',
  'lastUpdated',
  'catalogListingOnly',
] as const satisfies readonly (keyof Company)[];

export type PublicCompanyKey = (typeof PUBLIC_COMPANY_KEYS)[number];

/** Public lists use name, then id or slug. This is not a quality rank. */
export function comparePublicCompaniesByName(a: NamedCompany, b: NamedCompany): number {
  const nameDiff = (a.name || '').localeCompare(b.name || '', 'en', { sensitivity: 'base' });
  if (nameDiff !== 0) return nameDiff;
  const aKey = a.id || a.slug || '';
  const bKey = b.id || b.slug || '';
  return aKey.localeCompare(bKey);
}

/**
 * Keep `reputationScore` on the Company shape for internal callers.
 * Public JSON and client props always send 0 instead of a real 0–100 score, pick
 * only PUBLIC_COMPANY_KEYS, and leave out stored Google/BBB keys, fmcsaRaw, and ein.
 */
export function stripPublicReputationScore<T extends { reputationScore?: number }>(company: T): T {
  const src = omitStoredThirdPartyFields(company) as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  for (const key of PUBLIC_COMPANY_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(src, key)) continue;
    if (src[key] === undefined) continue;
    next[key] = src[key];
  }
  next.reputationScore = 0;
  delete next.fmcsaRaw;
  delete next.ein;
  return next as T;
}
