import { findReviewedSaferSnapshotForListing } from '@/lib/fmcsa/reviewed-safer-snapshots';

/**
 * The authority evidence contract (MOVE-SEO-RELIABILITY-001E).
 *
 * Current operating authority is established only by:
 * 1. a stored FMCSA carrier record for this listing's own USDOT (the record names that USDOT)
 *    that is active, allowed to operate, not out of service, and carries an active common,
 *    contract or broker authority code;
 * 2. a reviewed SAFER snapshot for this business (USDOT and name, see
 *    findReviewedSaferSnapshotForListing);
 * 3. a SAFER household-goods audit that says authorized.
 *
 * None of these establishes it alone: the stored authority_active flag, a check timestamp, a
 * stored raw object (a failed lookup stores one too), a USDOT or MC number, an "interstate"
 * scope, or an entity type.
 */

type CarrierLike = Record<string, unknown>;

export type InterstateAuthorityInput = {
  usdotNumber?: string | null;
  /** Listing name. A reviewed snapshot counts only for the business it names. */
  name?: string | null;
  serviceScope?: string | null;
  authorityActive?: boolean | null;
  outOfService?: boolean | null;
  usdotStatus?: string | null;
  saferHhgAuditCategory?: string | null;
};

function asRecord(value: unknown): CarrierLike | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as CarrierLike) : null;
}

function digits(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '').replace(/^0+/, '');
}

function upper(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

function isActiveCode(value: unknown): boolean {
  const code = upper(value);
  return code === 'A' || code === 'ACTIVE';
}

/**
 * The FMCSA carrier record stored for this USDOT, or null.
 *
 * The record must name a USDOT, and it must be this one. A failed lookup stores an object with
 * no carrier record; a record fetched for another number names another USDOT. Neither is
 * evidence for this listing.
 */
export function matchedFmcsaCarrierRecord(raw: unknown, usdot: string | null | undefined): CarrierLike | null {
  const root = asRecord(raw);
  if (!root) return null;
  const canonical = digits(usdot);
  if (!canonical) return null;
  const carrier =
    asRecord(root.carrier) ?? asRecord(asRecord(root.content)?.carrier) ?? root;
  const recordDot = digits(carrier.dotNumber ?? carrier.dot_number ?? carrier.usdot);
  if (!recordDot || recordDot !== canonical) return null;
  return carrier;
}

function recordInactive(carrier: CarrierLike): boolean {
  const status = upper(carrier.statusCode);
  if (status === 'I' || status === 'INACTIVE') return true;
  const allowed = upper(carrier.allowedToOperate ?? carrier.allowToOperate);
  return allowed === 'N' || allowed === 'NO';
}

function recordOutOfService(carrier: CarrierLike): boolean {
  return Boolean(carrier.oosDate) || upper(carrier.outOfService) === 'Y';
}

export type FmcsaRecordAuthority = {
  /** True: current authority on the matched record. False: the record says no. Null: no record says. */
  active: boolean | null;
  carrier: boolean;
  broker: boolean;
};

/** Operating authority read from the matched FMCSA carrier record, by role. */
export function fmcsaRecordAuthority(raw: unknown, usdot: string | null | undefined): FmcsaRecordAuthority {
  const carrier = matchedFmcsaCarrierRecord(raw, usdot);
  if (!carrier) return { active: null, carrier: false, broker: false };
  if (recordInactive(carrier) || recordOutOfService(carrier)) {
    return { active: false, carrier: false, broker: false };
  }
  const codes = [carrier.commonAuthorityStatus, carrier.contractAuthorityStatus, carrier.brokerAuthorityStatus];
  const carrierActive = isActiveCode(carrier.commonAuthorityStatus) || isActiveCode(carrier.contractAuthorityStatus);
  const brokerActive = isActiveCode(carrier.brokerAuthorityStatus);
  if (carrierActive || brokerActive) return { active: true, carrier: carrierActive, broker: brokerActive };
  // Codes on the record and none active: no current authority. No codes at all: unknown.
  return { active: codes.some((code) => upper(code)) ? false : null, carrier: false, broker: false };
}

/**
 * The stored row's authority, read through the matched FMCSA record.
 *
 * A stored `authority_active = true` never counts alone: state-register imports and failed
 * lookups write it too. A stored false still reads as not confirmed.
 */
export function storedAuthorityActive(row: {
  authority_active?: unknown;
  usdot_number?: unknown;
  fmcsa_raw?: unknown;
}): boolean | null {
  const fromRecord = fmcsaRecordAuthority(row.fmcsa_raw, String(row.usdot_number ?? '')).active;
  if (fromRecord !== null) return fromRecord;
  return row.authority_active === false ? false : null;
}

/**
 * Whether a record on file confirms active interstate operating authority.
 *
 * `authorityActive` is read as already resolved under the contract above (mapCompanyRow and
 * applyRegulatoryEvidenceToCompany produce it). Never counts: a USDOT or MC number, an ACTIVE
 * USDOT registration, an "interstate" scope, or a Carrier entity type.
 */
export function hasConfirmedInterstateAuthority(input: InterstateAuthorityInput): boolean {
  if (input.serviceScope === 'intrastate') return false;
  if (input.outOfService === true) return false;
  const status = (input.usdotStatus ?? '').toUpperCase();
  if (status === 'OUT OF SERVICE' || status === 'INACTIVE') return false;
  if (input.authorityActive === false) return false;
  if (input.authorityActive === true) return true;
  if (input.saferHhgAuditCategory === 'authorized_hhg_mover') return true;
  const snapshot = findReviewedSaferSnapshotForListing(input);
  return Boolean(
    snapshot &&
      snapshot.operation === 'interstate' &&
      (snapshot.householdGoodsMotorCarrier || snapshot.householdGoodsBroker)
  );
}
