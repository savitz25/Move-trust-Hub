/**
 * What one FMCSA lookup actually observed.
 *
 * Every rule returns `null` for "not observed". A missing field, a failed request, an
 * unrecognised response, or evidence that contradicts itself is never turned into
 * `true`, `false`, or a number. Pure functions: no network, no database, no clock.
 */
import { normalizeFmcsaUsdot, usdotOnFmcsaRaw } from '@/lib/fmcsa/complaint-evidence';

type Json = Record<string, unknown>;

export type Observed<T> = {
  value: T | null;
  /** Why the value is unknown. Absent when it was observed. */
  gap?: string;
};

function asRecord(value: unknown): Json | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
}

function flag(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

function hasText(value: unknown): boolean {
  return value != null && String(value).trim() !== '';
}

// ── operating authority ──────────────────────────────────────────────────────

type AuthorityCode = 'active' | 'not_active' | 'unknown';

function authorityCode(value: unknown): AuthorityCode {
  const code = flag(value);
  if (code === 'A' || code === 'ACTIVE') return 'active';
  if (code === 'I' || code === 'INACTIVE' || code === 'N' || code === 'NONE') return 'not_active';
  return 'unknown';
}

export function allowedToOperateFlag(carrier: Json): boolean | null {
  const allowed = flag(carrier.allowedToOperate ?? carrier.allowToOperate);
  if (allowed === 'Y') return true;
  if (allowed === 'N') return false;
  return null;
}

/**
 * Active operating authority needs both `allowedToOperate = Y` and an active authority
 * code. `allowedToOperate = Y` alone is common for carriers with no active authority.
 *
 * Broker authority does not authorize a motor carrier. A record FMCSA types as a carrier
 * whose only active code is broker authority is left unknown for review.
 */
export function observeOperatingAuthority(carrier: Json): Observed<boolean> {
  const allowed = allowedToOperateFlag(carrier);
  if (allowed === false) return { value: false };

  const common = authorityCode(carrier.commonAuthorityStatus);
  const contract = authorityCode(carrier.contractAuthorityStatus);
  const broker = authorityCode(carrier.brokerAuthorityStatus);
  const codes = [common, contract, broker];

  if (codes.every((code) => code === 'not_active')) return { value: false };
  if (allowed === null) return { value: null, gap: 'allowed_to_operate_missing' };
  if (common === 'active' || contract === 'active') return { value: true };
  if (broker === 'active') {
    const census = asRecord(carrier.censusTypeId);
    const type = flag(census?.censusTypeDesc ?? census?.censusType ?? carrier.entityType);
    if (type === 'CARRIER' || type === 'C') {
      return { value: null, gap: 'only_broker_authority_on_carrier_record' };
    }
    return { value: true };
  }
  return { value: null, gap: 'authority_codes_incomplete' };
}

// ── out of service ───────────────────────────────────────────────────────────

export type OosListResponse =
  | { status: 'complete'; rows: Json[] }
  | { status: 'failed' | 'unrecognized' };

const OOS_CONTENT_KEYS = ['oos', 'oosList', 'outOfService'] as const;

function oosRow(row: Json): Json {
  return asRecord(row.oos) ?? row;
}

function oosRowDated(row: Json): boolean {
  const order = oosRow(row);
  return hasText(order.oosDate) || hasText(order.outOfServiceDate);
}

/**
 * QCMobile list endpoints answer `{ "content": [ { "<name>": {...} } ] }`, and an empty
 * list is `{ "content": [] }` (docs/task-002-fmcsa-research.json). The keyed-object form is
 * also accepted. Anything else, including a missing or null `content`, says nothing about
 * out-of-service orders.
 */
export function readOosListResponse(json: Json | null): OosListResponse {
  if (json === null) return { status: 'failed' };
  let list: unknown = json.content;
  const keyed = asRecord(list);
  if (keyed) {
    const key = OOS_CONTENT_KEYS.find((name) => keyed[name] != null);
    const value = key ? keyed[key] : undefined;
    list = asRecord(value) ? [value] : value;
  }
  if (!Array.isArray(list)) return { status: 'unrecognized' };
  const rows = list.map(asRecord);
  if (rows.some((row) => row === null || !oosRowDated(row))) return { status: 'unrecognized' };
  return { status: 'complete', rows: rows as Json[] };
}

/**
 * `true` from the carrier record alone is enough. `false` needs a clean carrier record and a
 * complete, empty order list. A dated order beside `allowedToOperate = Y` and a clean carrier
 * record is contradictory (it may be a past order), so it is unknown.
 */
export function observeOutOfService(carrier: Json, list: OosListResponse): Observed<boolean> {
  if (
    flag(carrier.outOfService) === 'Y' ||
    hasText(carrier.oosDate) ||
    hasText(carrier.outOfServiceDate)
  ) {
    return { value: true };
  }
  if (list.status !== 'complete') return { value: null, gap: `out_of_service_list_${list.status}` };
  if (list.rows.length === 0) return { value: false };
  if (allowedToOperateFlag(carrier) === true) {
    return { value: null, gap: 'out_of_service_evidence_conflicts' };
  }
  return { value: true };
}

// ── identity ─────────────────────────────────────────────────────────────────

/** Null when the record is for exactly this USDOT. Otherwise the reason it must not be used. */
export function usdotIdentityError(
  companyUsdot: string | null | undefined,
  snapshot: { dotNumber?: string | null; raw?: unknown }
): string | null {
  const company = normalizeFmcsaUsdot(companyUsdot);
  if (!company) return 'Company has no USDOT number to match';
  // The record itself must name the USDOT. snapshot.dotNumber can be the number we asked for.
  const named = usdotOnFmcsaRaw(snapshot.raw);
  if (!named) return `FMCSA record does not include a USDOT, so it cannot be matched to company USDOT ${company}`;
  const other = [named, normalizeFmcsaUsdot(snapshot.dotNumber)].find((dot) => dot && dot !== company);
  return other
    ? `FMCSA lookup returned USDOT ${other}, which does not match company USDOT ${company}`
    : null;
}
