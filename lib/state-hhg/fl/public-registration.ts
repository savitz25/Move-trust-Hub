/**
 * Server-only read of the one Florida FDACS registration shown on a state-only profile.
 * Exact company and registration number, and a VERIFIED link. Null when there is no such row
 * or it cannot be read: the profile then shows the registration with its status not confirmed.
 */
import 'server-only';

import { buildCountyServiceClient } from '@/lib/county-regulatory/shared/fetch-published-county-credentials';
import { isAnonymousPublicProfileAllowed } from '@/lib/provider/publication';
import type { PublicationState } from '@/lib/provider/types';

export type FloridaPublicRegistration = {
  status: string | null;
  source: string | null;
  expirationDate: string | null;
  retrievedAt: string | null;
};

export async function getFloridaRegistrationForPublicProfile(input: {
  companyId: string;
  publicationState?: PublicationState | null;
  authorityNumber: string;
}): Promise<FloridaPublicRegistration | null> {
  if (!input.authorityNumber || !isAnonymousPublicProfileAllowed(input)) return null;
  try {
    const db = buildCountyServiceClient();
    if (!db) return null;
    const { data, error } = await db
      .from('provider_state_authority')
      .select('status, source, expiration_date, retrieved_at')
      .eq('company_id', input.companyId)
      .eq('state_code', 'FL')
      .eq('authority_type', 'intrastate_mover_registration')
      .eq('authority_number', input.authorityNumber)
      .eq('verification_state', 'VERIFIED')
      .limit(2);
    if (error || data?.length !== 1) return null;
    const row = data[0] as Record<string, string | null>;
    return {
      status: row.status,
      source: row.source,
      expirationDate: row.expiration_date,
      retrievedAt: row.retrieved_at,
    };
  } catch {
    return null;
  }
}
