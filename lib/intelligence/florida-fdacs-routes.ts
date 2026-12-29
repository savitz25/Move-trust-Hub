/** Public list routes for the four acquired Florida FDACS homepage measures. */
import { isConsumerVisibleCompany } from '@/lib/provider/publication';
import type { PublicationState } from '@/lib/provider/types';
import { resolveCredentialCurrency } from '@/lib/credentials/credential-currency';
import { FL_FDACS_IN_FORCE_STATUSES } from '@/lib/state-hhg/fl/profile-presentation';

export const FDACS_LIST_ROUTES = {
  florida_fdacs_im_registrations: '/florida/registrations',
  florida_fdacs_im_active_registrations: '/florida/registrations?status=active',
  florida_fdacs_mb_active_registrations: '/florida/moving-brokers',
  florida_fdacs_verified_identity_links: '/florida/verified-links',
} as const;

export type FdacsListKind = keyof typeof FDACS_LIST_ROUTES;

export const FDACS_LIST_GRAIN =
  'FDACS intrastate mover registrations — not the FMCSA interstate directory. A Florida HQ is not this list.';

/** Table status. A stored "active" is current only while the recorded term runs. */
export function fdacsStatusLabel(
  row: { status?: string | null; expirationDate?: string | null; retrievedAt?: string | null },
  now?: Date,
): string {
  const status = (row.status ?? '').trim();
  const { currency } = resolveCredentialCurrency(
    {
      storedStatus: status,
      inForceStatuses: FL_FDACS_IN_FORCE_STATUSES,
      expirationDate: row.expirationDate,
      sourceCheckedAt: row.retrievedAt,
    },
    now,
  );
  switch (currency) {
    case 'current':
      return 'Current as of last source check';
    case 'expired':
      return 'Expired';
    case 'renewal_verification_required':
      return 'Term ended, renewal needs verification';
    case 'not_in_force':
      return status.charAt(0).toUpperCase() + status.slice(1);
    default:
      return 'Not confirmed';
  }
}

/** Public company profile only. A verified link to a non-public row is not a profile URL. */
export function fdacsProfileHref(company: {
  slug?: string | null;
  publicationState?: string | null;
} | null): string | null {
  const slug = (company?.slug ?? '').trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) return null;
  if (!isConsumerVisibleCompany({ publicationState: (company?.publicationState ?? null) as PublicationState | null })) {
    return null;
  }
  return `/companies/${slug}`;
}
