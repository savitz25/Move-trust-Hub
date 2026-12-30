import {
  CREDENTIAL_COUNT_GROUPS,
  type CredentialCurrencyCounts,
} from '@/lib/credentials/credential-currency';
import type { FloridaRegistrationCounts } from './florida-registration-counts';
import type { MoveHomepageMeasure } from './move-home-evidence-inventory';

const number = new Intl.NumberFormat('en-US');

function breakdown(counts: CredentialCurrencyCounts): string {
  const groups = CREDENTIAL_COUNT_GROUPS.map((g) => `${g.label}: ${number.format(counts[g.key])}`);
  return `Of ${number.format(counts.total)} stored registrations. ${groups.join('. ')}.`;
}

/**
 * The checked-in network file holds how many registrations were stored as active when it was
 * built. When today's rows can be read, show the current count and the other groups instead.
 * Without them the stored measure keeps its own label, which says when it was recorded.
 */
export function withFloridaRegistrationCounts(
  measures: MoveHomepageMeasure[],
  counts: FloridaRegistrationCounts | null,
): MoveHomepageMeasure[] {
  if (!counts) return measures;
  const live: Record<string, { label: string; counts: CredentialCurrencyCounts }> = {
    florida_fdacs_im_active_registrations: {
      label: 'Florida FDACS mover registrations current as of last source check',
      counts: counts.movers,
    },
    florida_fdacs_mb_active_registrations: {
      label: 'Florida moving-broker registrations current as of last source check',
      counts: counts.brokers,
    },
  };
  return measures.map((measure) => {
    const row = live[measure.key];
    if (!row) {
      return measure.key === 'florida_fdacs_im_registrations'
        ? { ...measure, value: counts.movers.total }
        : measure;
    }
    return {
      ...measure,
      label: row.label,
      value: row.counts.current,
      description: breakdown(row.counts),
      trace: {
        ...measure.trace,
        counts: 'Registrations FDACS listed as active, whose recorded term has not ended.',
        currentActiveRule:
          'Listed as active, expiration date not passed, and source read within the last year.',
      },
    };
  });
}
