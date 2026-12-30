import { SAFER_HHG_AUDIT_KEY, normalizeUsdotDigits } from '@/lib/fmcsa/fmcsa-raw-write.mjs';

import { extractCargoCarried } from '@/lib/fmcsa/carrier-fields';
import { unwrapFmcsaCarrier } from '@/lib/fmcsa/regulatory-evidence';

/**
 * Reads the FMCSA cargo-carried list captured in fmcsa_raw (root `_supplemental`,
 * inline, or a nested QCMobile carrier object).
 * true = a non-empty list names Household Goods.
 * false = a non-empty list was captured without Household Goods (confirmed non-HHG).
 * null = no list, or an empty list, was captured. Callers fall back to other evidence.
 * Never inferred from a name, USDOT, or MC.
 */
export function householdGoodsCargoListedFromRaw(raw: unknown): boolean | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidates = [raw as Record<string, unknown>, unwrapFmcsaCarrier(raw)];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const cargo = extractCargoCarried(candidate);
    if (cargo && cargo.trim()) return /household\s*goods/i.test(cargo);
  }
  return null;
}

/** Dec 23 2026 SAFER HHG audit categories, as written by the Step 2 backfill draft. */
export const SAFER_HHG_AUDIT_CATEGORIES = [
  'authorized_hhg_mover',
  'general_freight_only',
  'broker_hhg_only',
  'not_authorized_or_oos',
  'hhg_freight_forwarder',
  'unknown_inactive_record',
  'unclassified',
] as const;

export type SaferHhgAuditCategory = (typeof SAFER_HHG_AUDIT_CATEGORIES)[number];

/**
 * Read-side result, never written by the backfill: an audit is on file, but it names a
 * different USDOT than the company. It says nothing about this company, so it is not
 * "no audit": it never supports household goods and never opens the pre-backfill fallback.
 */
export const SAFER_HHG_AUDIT_UNVERIFIED = 'unverified';

export type SaferHhgAuditResult = SaferHhgAuditCategory | typeof SAFER_HHG_AUDIT_UNVERIFIED;

/** Top-level fmcsa_raw key the backfill writes. Separate from every QCMobile key. */
export { SAFER_HHG_AUDIT_KEY };

/**
 * Reads fmcsa_raw._safer_hhg_audit.category.
 * null = no audit on file (backfill not applied to this row). Callers keep the
 * pre-backfill fallback. 'unverified' = the audit names a USDOT other than canonicalUsdot.
 * When an audit object is on file but its category is missing or unrecognised,
 * returns 'unclassified', so it never counts as an authorized HHG mover.
 */
export function saferHhgAuditCategoryFromRaw(
  raw: unknown,
  canonicalUsdot?: string | null
): SaferHhgAuditResult | null {
  return saferHhgAuditFromRaw(raw, canonicalUsdot)?.category ?? null;
}

/** SAFER categories that confirm the USDOT is not a household-goods motor carrier. */
export const SAFER_HHG_CONFIRMED_NON_MOVER: readonly SaferHhgAuditCategory[] = [
  'general_freight_only',
  'broker_hhg_only',
  'hhg_freight_forwarder',
];

export type SaferHhgAudit = {
  category: SaferHhgAuditResult;
  outOfService: boolean;
  /** USDOT the backfill matched, digits only. null on audits written before it was stored. */
  usdot: string | null;
  /** When the audit looked the USDOT up in SAFER (ISO time). */
  lookedUpAt: string | null;
  /** SAFER's own "data as of" date for the lookup. */
  saferDataAsOf: string | null;
  /** SAFER USDOT status as the audit recorded it (ACTIVE, OUT-OF-SERVICE), or null. */
  usdotStatus?: string | null;
};

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Reads fmcsa_raw._safer_hhg_audit. null = no audit on file.
 * With canonicalUsdot (null = the company has no USDOT), an audit that records a different
 * USDOT is 'unverified', and that carrier's status and dates are not returned. Omit
 * canonicalUsdot to read the audit as stored.
 * outOfService is true only when the audit's SAFER usdot_status is OUT-OF-SERVICE.
 */
export function saferHhgAuditFromRaw(raw: unknown, canonicalUsdot?: string | null): SaferHhgAudit | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const audit = (raw as Record<string, unknown>)[SAFER_HHG_AUDIT_KEY];
  if (audit === undefined || audit === null) return null;
  if (typeof audit !== 'object' || Array.isArray(audit)) {
    return { category: 'unclassified', outOfService: false, usdot: null, lookedUpAt: null, saferDataAsOf: null };
  }
  const record = audit as Record<string, unknown>;
  const auditUsdot = record.usdot == null ? '' : normalizeUsdotDigits(record.usdot);
  if (auditUsdot && canonicalUsdot !== undefined && normalizeUsdotDigits(canonicalUsdot ?? '') !== auditUsdot) {
    return {
      category: SAFER_HHG_AUDIT_UNVERIFIED,
      outOfService: false,
      usdot: auditUsdot,
      lookedUpAt: null,
      saferDataAsOf: null,
    };
  }
  const status = typeof record.usdot_status === 'string' ? record.usdot_status : '';
  const outOfService = /^out[\s-]*of[\s-]*service$/i.test(status.trim());
  const normalized = typeof record.category === 'string' ? record.category.trim().toLowerCase() : '';
  const category = (SAFER_HHG_AUDIT_CATEGORIES as readonly string[]).includes(normalized)
    ? (normalized as SaferHhgAuditCategory)
    : 'unclassified';
  return {
    category,
    outOfService,
    usdot: auditUsdot || null,
    lookedUpAt: stringOrNull(record.looked_up_at),
    saferDataAsOf: stringOrNull(record.safer_data_as_of),
    usdotStatus: stringOrNull(record.usdot_status),
  };
}
