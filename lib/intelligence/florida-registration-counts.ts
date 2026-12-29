/**
 * Counts of stored Florida FDACS registrations, grouped by the rule used on a single
 * registration. A stored "active" is never counted as current by itself.
 */
import {
  countCredentialCurrency,
  type CredentialCurrencyCounts,
} from '@/lib/credentials/credential-currency';
import { floridaRegistrationCurrency } from '@/lib/state-hhg/fl/profile-presentation';

export type FloridaRegistrationCounts = {
  movers: CredentialCurrencyCounts;
  brokers: CredentialCurrencyCounts;
};

type RegistrationRow = {
  authority_type: string;
  status: string | null;
  expiration_date: string | null;
  retrieved_at: string | null;
};

const PAGE_SIZE = 1000;
const MAX_ROWS = 20_000;
const MOVER = 'intrastate_mover_registration';
const BROKER = 'intrastate_hhg_broker';

export function countFloridaRegistrations(
  rows: readonly RegistrationRow[],
  now: Date = new Date(),
): FloridaRegistrationCounts {
  const count = (type: string) =>
    countCredentialCurrency(
      rows
        .filter((row) => row.authority_type === type)
        .map((row) => floridaRegistrationCurrency(row, now).currency),
    );
  return { movers: count(MOVER), brokers: count(BROKER) };
}

/** Throws on a failed or incomplete read, so a partial count is never shown. */
export async function readFloridaRegistrationCounts(
  db: { from: (table: string) => any },
  now: Date = new Date(),
): Promise<FloridaRegistrationCounts> {
  const rows: RegistrationRow[] = [];
  let expected: number | null = null;
  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    const { data, count, error } = await db
      .from('provider_state_authority')
      .select('id, authority_type, status, expiration_date, retrieved_at', { count: 'exact' })
      .eq('state_code', 'FL')
      .in('authority_type', [MOVER, BROKER])
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error || !Array.isArray(data) || typeof count !== 'number') {
      throw new Error('Florida registration rows could not be read');
    }
    expected ??= count;
    rows.push(...(data as RegistrationRow[]));
    if (data.length < PAGE_SIZE || rows.length >= expected) break;
  }
  if (!expected || rows.length !== expected) {
    throw new Error('Florida registration rows are incomplete');
  }
  return countFloridaRegistrations(rows, now);
}
