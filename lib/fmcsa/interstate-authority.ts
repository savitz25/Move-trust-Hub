import { findReviewedSaferSnapshot } from '@/lib/fmcsa/reviewed-safer-snapshots';

export type InterstateAuthorityInput = {
  usdotNumber?: string | null;
  serviceScope?: string | null;
  authorityActive?: boolean | null;
  outOfService?: boolean | null;
  usdotStatus?: string | null;
  saferHhgAuditCategory?: string | null;
};

/**
 * The stored authority flag, read as an FMCSA fact.
 *
 * State-register imports write `authority_active = true` with no FMCSA check, so a true flag
 * counts only when a check date or an FMCSA record is stored with it. Otherwise it is unknown.
 */
export function storedAuthorityActive(row: {
  authority_active?: unknown;
  fmcsa_last_checked?: unknown;
  fmcsa_raw?: unknown;
}): boolean | null {
  if (row.authority_active === false) return false;
  if (row.authority_active !== true) return null;
  return row.fmcsa_last_checked || row.fmcsa_raw ? true : null;
}

/**
 * Whether a record on file confirms active interstate operating authority.
 *
 * Counts: the stored FMCSA operating-authority flag, a SAFER household-goods audit that says
 * authorized, or a reviewed SAFER snapshot with household-goods authority.
 *
 * Never counts: a USDOT or MC number, an ACTIVE USDOT registration, an "interstate" service
 * scope, or a Carrier entity type. Each can exist without operating authority. An unknown
 * flag is unknown, not active.
 */
export function hasConfirmedInterstateAuthority(input: InterstateAuthorityInput): boolean {
  if (input.serviceScope === 'intrastate') return false;
  if (input.outOfService === true) return false;
  const status = (input.usdotStatus ?? '').toUpperCase();
  if (status === 'OUT OF SERVICE' || status === 'INACTIVE') return false;
  if (input.authorityActive === false) return false;
  if (input.authorityActive === true) return true;
  if (input.saferHhgAuditCategory === 'authorized_hhg_mover') return true;
  const snapshot = findReviewedSaferSnapshot(input.usdotNumber);
  return Boolean(
    snapshot &&
      snapshot.operation === 'interstate' &&
      (snapshot.householdGoodsMotorCarrier || snapshot.householdGoodsBroker)
  );
}
