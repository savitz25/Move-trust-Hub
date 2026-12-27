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

/** Top-level fmcsa_raw key the backfill writes. Separate from every QCMobile key. */
export const SAFER_HHG_AUDIT_KEY = '_safer_hhg_audit';

/**
 * Reads fmcsa_raw._safer_hhg_audit.category.
 * null = no audit on file (backfill not applied to this row). Callers keep the
 * pre-backfill fallback.
 * When an audit object is on file but its category is missing or unrecognised,
 * returns 'unclassified', so it never counts as an authorized HHG mover.
 */
export function saferHhgAuditCategoryFromRaw(raw: unknown): SaferHhgAuditCategory | null {
  return saferHhgAuditFromRaw(raw)?.category ?? null;
}

/** SAFER categories that confirm the USDOT is not a household-goods motor carrier. */
export const SAFER_HHG_CONFIRMED_NON_MOVER: readonly SaferHhgAuditCategory[] = [
  'general_freight_only',
  'broker_hhg_only',
  'hhg_freight_forwarder',
];

/**
 * Reads fmcsa_raw._safer_hhg_audit. null = no audit on file.
 * outOfService is true only when the audit's SAFER usdot_status is OUT-OF-SERVICE.
 */
export function saferHhgAuditFromRaw(
  raw: unknown
): { category: SaferHhgAuditCategory; outOfService: boolean } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const audit = (raw as Record<string, unknown>)[SAFER_HHG_AUDIT_KEY];
  if (audit === undefined || audit === null) return null;
  if (typeof audit !== 'object' || Array.isArray(audit)) {
    return { category: 'unclassified', outOfService: false };
  }
  const record = audit as Record<string, unknown>;
  const status = typeof record.usdot_status === 'string' ? record.usdot_status : '';
  const outOfService = /^out[\s-]*of[\s-]*service$/i.test(status.trim());
  const normalized = typeof record.category === 'string' ? record.category.trim().toLowerCase() : '';
  const category = (SAFER_HHG_AUDIT_CATEGORIES as readonly string[]).includes(normalized)
    ? (normalized as SaferHhgAuditCategory)
    : 'unclassified';
  return { category, outOfService };
}
