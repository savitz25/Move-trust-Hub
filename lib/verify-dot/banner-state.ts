/**
 * Verify DOT result banners.
 * Local / in-state reassurance is only for an active USDOT with no interstate OA.
 * Inactive / not-allowed-to-operate registrations get a warning instead.
 */

import {
  isActiveBrokerInterstatePath,
  shouldForceIntrastateFromAuthority,
  type AuthorityRoutingInput,
} from '@/lib/fmcsa/authority-routing';

export type VerifyDotBannerKind = 'inactive_usdot' | 'local_only' | 'active_broker' | 'none';

export type VerifyDotBannerInput = AuthorityRoutingInput & {
  outOfService?: boolean | string | null;
  interstateHhgAuthority?: string | null;
  statusCode?: string | null;
};

export type VerifyDotBannerState = {
  kind: VerifyDotBannerKind;
  forceLocalFromAuthority: boolean;
  inactiveWarning: boolean;
  headline: string | null;
  badge: string | null;
  detail: string | null;
};

function norm(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase();
}

function outOfServiceFlag(value: boolean | string | null | undefined): boolean {
  if (value === true) return true;
  const text = norm(typeof value === 'string' ? value : '');
  return text === 'Y' || text === 'YES' || text === 'TRUE' || text === 'OUT OF SERVICE';
}

export function isInactiveOrUnauthorizedUsdot(input: VerifyDotBannerInput): boolean {
  if (input.interstateHhgAuthority === 'inactive') return true;
  if (outOfServiceFlag(input.outOfService)) return true;

  const statusCode = norm(input.statusCode);
  if (statusCode === 'I' || statusCode === 'INACTIVE') return true;

  const status = norm(input.usdotStatus);
  if (
    status === 'INACTIVE' ||
    status === 'I' ||
    status === 'OUT OF SERVICE' ||
    status === 'NOT AUTHORIZED'
  ) {
    return true;
  }

  const allowed = norm(input.allowedToOperate);
  if (allowed === 'N' || allowed === 'NO') return true;

  const authority = norm(input.authorityStatus);
  return (
    authority.includes('REGISTRATION INACTIVE') ||
    authority.includes('NOT ALLOWED TO OPERATE') ||
    authority.includes('OUT-OF-SERVICE')
  );
}

function inactiveBannerCopy(input: VerifyDotBannerInput): {
  headline: string;
  badge: string;
  detail: string;
} {
  const allowed = norm(input.allowedToOperate);
  const authority = (input.authorityStatus ?? '').trim();
  const notAuthorized =
    allowed === 'N' ||
    allowed === 'NO' ||
    /not allowed to operate|not authorized/i.test(authority);
  const inactiveRegistration =
    input.interstateHhgAuthority === 'inactive' ||
    /registration inactive/i.test(authority) ||
    norm(input.statusCode) === 'I' ||
    norm(input.usdotStatus) === 'INACTIVE';

  if (outOfServiceFlag(input.outOfService)) {
    return {
      headline: 'USDOT out of service',
      badge: 'Not authorized to operate',
      detail:
        'FMCSA reports an out-of-service order for this USDOT. Do not treat this record as a current interstate or local household-goods mover.',
    };
  }

  if (inactiveRegistration && !notAuthorized) {
    return {
      headline: 'USDOT registration inactive',
      badge: 'Not a current operating record',
      detail:
        'Matched FMCSA census evidence shows this USDOT registration is inactive. This is not a legitimate local / in-state mover listing, and it is not current interstate authority.',
    };
  }

  return {
    headline: 'USDOT not authorized to operate',
    badge: 'Not authorized to operate',
    detail:
      'FMCSA census evidence shows this USDOT is not allowed to operate. Do not treat this record as a legitimate local / in-state mover or as current interstate authority.',
  };
}

export function resolveVerifyDotBannerState(
  input: VerifyDotBannerInput,
): VerifyDotBannerState {
  if (isInactiveOrUnauthorizedUsdot(input)) {
    const copy = inactiveBannerCopy(input);
    return {
      kind: 'inactive_usdot',
      forceLocalFromAuthority: false,
      inactiveWarning: true,
      headline: copy.headline,
      badge: copy.badge,
      detail: copy.detail,
    };
  }

  if (isActiveBrokerInterstatePath(input)) {
    return {
      kind: 'active_broker',
      forceLocalFromAuthority: false,
      inactiveWarning: false,
      headline: 'Active FMCSA broker',
      badge: 'Interstate directory',
      detail: null,
    };
  }

  if (shouldForceIntrastateFromAuthority(input)) {
    return {
      kind: 'local_only',
      forceLocalFromAuthority: true,
      inactiveWarning: false,
      headline: 'No interstate operating authority',
      badge: 'Local / in-state only',
      detail:
        'This USDOT may show as active, but FMCSA lists no interstate Operating Authority (Not Authorized). Many legitimate local movers register a USDOT for customer trust without applying for interstate authority. Treat this carrier as local / in-state only — not an interstate mover.',
    };
  }

  return {
    kind: 'none',
    forceLocalFromAuthority: false,
    inactiveWarning: false,
    headline: null,
    badge: null,
    detail: null,
  };
}
