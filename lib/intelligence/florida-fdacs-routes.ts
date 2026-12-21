/** Public list routes for the four acquired Florida FDACS homepage measures. */
import { isConsumerVisibleCompany } from '@/lib/provider/publication';
import type { PublicationState } from '@/lib/provider/types';

export const FDACS_LIST_ROUTES = {
  florida_fdacs_im_registrations: '/florida/registrations',
  florida_fdacs_im_active_registrations: '/florida/registrations?status=active',
  florida_fdacs_mb_active_registrations: '/florida/moving-brokers',
  florida_fdacs_verified_identity_links: '/florida/verified-links',
} as const;

export type FdacsListKind = keyof typeof FDACS_LIST_ROUTES;

export const FDACS_LIST_GRAIN =
  'FDACS intrastate mover registrations — not the FMCSA interstate directory. A Florida HQ is not this list.';

export function fdacsStatusLabel(status: string | null | undefined): string {
  const value = (status ?? '').trim();
  if (!value) return 'Not recorded';
  return value.charAt(0).toUpperCase() + value.slice(1);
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
