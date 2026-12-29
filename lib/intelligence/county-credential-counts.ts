import {
  countCredentialCurrency,
  resolveCredentialCurrency,
  type CredentialCurrencyCounts,
} from '@/lib/credentials/credential-currency';
import { MDC_IN_FORCE_STATUSES, MDC_SOURCE_KEY } from '@/lib/county-regulatory/mdc/public-read-core';
import { PBC_IN_FORCE_STATUSES, PBC_SOURCE_KEY } from '@/lib/county-regulatory/pbc/public-read-core';
import {
  storedCountyStatus,
  type CountyCredentialRow,
} from '@/lib/county-regulatory/shared/public-read-gate';

const IN_FORCE: Record<string, readonly string[]> = {
  [PBC_SOURCE_KEY]: PBC_IN_FORCE_STATUSES,
  [MDC_SOURCE_KEY]: MDC_IN_FORCE_STATUSES,
};

/** Published county credentials by the rule used on a company profile. */
export function countPublishedCountyCredentials(
  sourceKey: string,
  rows: ReadonlyArray<
    Pick<CountyCredentialRow, 'normalized_status' | 'source_status' | 'expiration_date' | 'retrieved_at'>
  >,
  now?: Date,
): CredentialCurrencyCounts {
  return countCredentialCurrency(
    rows.map(
      (row) =>
        resolveCredentialCurrency(
          {
            storedStatus: storedCountyStatus(row),
            inForceStatuses: IN_FORCE[sourceKey] ?? [],
            expirationDate: row.expiration_date,
            sourceCheckedAt: row.retrieved_at,
          },
          now,
        ).currency,
    ),
  );
}
