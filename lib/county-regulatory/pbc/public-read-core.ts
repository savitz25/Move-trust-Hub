/**
 * Pure fail-closed Palm Beach county credential presentation helpers.
 * No feature flags. No INTERNAL_ONLY render path. PUBLISHED gate is real.
 *
 * Testable with fixtures without production DB or bypass switches.
 * Uses shared county public-read gate (generalized in MDC-PROD-003).
 */
import type { PublicationState } from '@/lib/provider/types';
import {
  filterPublishedCountyCredentialRows,
  type CountyCredentialRow,
} from '@/lib/county-regulatory/shared/public-read-gate';
import {
  credentialStatusLabel,
  resolveCredentialCurrency,
  type CredentialCurrency,
} from '@/lib/credentials/credential-currency';

export const PBC_PUBLIC_READ_GOOGLE_PLACES_REQUESTS = 0 as const;
export const PBC_SOURCE_KEY = 'pbc-consumer-affairs-moving-business-permit' as const;
export const PBC_REGULATOR =
  'Palm Beach County Public Safety — Consumer Affairs Division' as const;
/** Official public licensed-mover lookup (attribution link). */
export const PBC_SOURCE_LOOKUP_URL =
  'https://discover.pbc.gov/publicsafety/consumeraffairs/Pages/Moving_App.aspx' as const;

export type PalmBeachPublishedPermit = {
  credentialNumber: string;
  status: string;
  statusPublicLabel: string;
  /** Never read from the stored status alone. */
  currency: CredentialCurrency;
  expirationDate: string | null;
  sourceCheckedOn: string | null;
  regulator: string;
  sourceKey: string;
  retrievedAt: string | null;
  fdacsIm: string | null;
};

/** Raw row shape used by fixture DB / service-role query results. */
export type PalmBeachCredentialRow = CountyCredentialRow;

/** County statuses that mean the permit was in force on the day the county record was read. */
const PBC_IN_FORCE_STATUSES = ['LICENSED', 'ACTIVE'] as const;
const PBC_CREDENTIAL_NOUN = 'County moving permit';

/**
 * Singular vs plural card heading for one or more published permits.
 * Spec: one MV → "Palm Beach County Moving Permit";
 * multiple current MVs → "Palm Beach County Moving Permits".
 */
export function palmBeachPermitBlockHeading(
  permits: ReadonlyArray<{ credentialNumber: string }>
): string {
  return permits.length > 1
    ? 'Palm Beach County Moving Permits'
    : 'Palm Beach County Moving Permit';
}

/**
 * Filter + map credential rows for public presentation.
 * REAL PUBLISHED gate — INTERNAL_ONLY / WITHHELD / wrong program never pass.
 */
export function selectPublishedPalmBeachPermits(input: {
  companyId: string;
  publicationState?: PublicationState | null;
  rows: PalmBeachCredentialRow[] | null | undefined;
  /** Simulated fetch failure — omit evidence, do not throw. */
  fetchError?: boolean;
  now?: Date;
}): PalmBeachPublishedPermit[] {
  const filtered = filterPublishedCountyCredentialRows({
    companyId: input.companyId,
    publicationState: input.publicationState,
    sourceKey: PBC_SOURCE_KEY,
    rows: input.rows,
    fetchError: input.fetchError,
  });
  return filtered.map((row) => {
    const status = String(row.normalized_status || row.source_status || 'UNKNOWN');
    const currency = resolveCredentialCurrency(
      {
        storedStatus: status,
        inForceStatuses: PBC_IN_FORCE_STATUSES,
        expirationDate: row.expiration_date,
        sourceCheckedAt: row.retrieved_at,
      },
      input.now
    );
    return {
      credentialNumber: String(row.credential_number),
      status,
      statusPublicLabel: credentialStatusLabel(currency, PBC_CREDENTIAL_NOUN, status),
      currency: currency.currency,
      expirationDate: currency.expirationDate,
      sourceCheckedOn: currency.sourceCheckedOn,
      regulator: String(row.regulator || PBC_REGULATOR),
      sourceKey: PBC_SOURCE_KEY,
      retrievedAt: row.retrieved_at ? String(row.retrieved_at) : null,
      fdacsIm: row.fdacs_im ? String(row.fdacs_im) : null,
    };
  });
}
