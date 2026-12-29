/**
 * What a stored state or county credential may say today.
 *
 * A stored status is what the source said on the day it was read. It never makes a credential
 * current by itself: the recorded expiration date decides, measured against today and against
 * the date the source was last read.
 *
 * - current: the source listed it as in force and its recorded term has not ended.
 * - expired: the recorded term had already ended when the source was last read.
 * - renewal_verification_required: the term ended after the last read, so a renewal may exist.
 * - not_in_force: the source itself reported another status (suspended, revoked, ...).
 * - unknown: no usable status, expiration date or read date, a status that contradicts the
 *   date, or a source read too long ago to support "current".
 *
 * Pure. Expiration dates are calendar dates; "today" is the date in Florida.
 */
export type CredentialCurrency =
  | 'current'
  | 'expired'
  | 'renewal_verification_required'
  | 'not_in_force'
  | 'unknown';

export type CredentialCurrencyInput = {
  storedStatus?: string | null;
  /** Stored statuses, upper case, that mean the source listed the credential as in force. */
  inForceStatuses: readonly string[];
  expirationDate?: string | null;
  /** When the source was last read for this credential. */
  sourceCheckedAt?: string | null;
};

export type CredentialCurrencyResult = {
  currency: CredentialCurrency;
  /** YYYY-MM-DD, or null when not recorded. */
  expirationDate: string | null;
  sourceCheckedOn: string | null;
};

/** A source read longer ago than this cannot support "current". */
export const MAX_SOURCE_AGE_DAYS = 365;

const UNKNOWN_STATUSES = new Set(['', 'UNKNOWN', 'NOT RECORDED']);

const FLORIDA_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** YYYY-MM-DD in Florida. */
export function floridaDate(value: Date): string {
  return FLORIDA_DATE.format(value);
}

/** A calendar date as recorded. The time part of a source timestamp is not used. */
function calendarDate(value: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec((value ?? '').trim());
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(iso) ? iso : null;
}

function readDate(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return calendarDate(text);
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : floridaDate(parsed);
}

export function resolveCredentialCurrency(
  input: CredentialCurrencyInput,
  now: Date = new Date(),
): CredentialCurrencyResult {
  const status = (input.storedStatus ?? '').trim().toUpperCase();
  const expirationDate = calendarDate(input.expirationDate);
  const sourceCheckedOn = readDate(input.sourceCheckedAt);
  const done = (currency: CredentialCurrency): CredentialCurrencyResult => ({
    currency,
    expirationDate,
    sourceCheckedOn,
  });

  const today = floridaDate(now);
  if (status === 'EXPIRED') {
    // "Expired" with a term that has not ended is a contradiction, not a status to repeat.
    return done(expirationDate && expirationDate >= today ? 'unknown' : 'expired');
  }
  const inForce = input.inForceStatuses.includes(status);
  if (!inForce && !UNKNOWN_STATUSES.has(status)) return done('not_in_force');

  // The recorded term ends at the close of the expiration date.
  if (expirationDate && expirationDate < today) {
    // Without a read date there is no evidence that a renewal could have followed the read.
    return done(
      sourceCheckedOn && sourceCheckedOn <= expirationDate
        ? 'renewal_verification_required'
        : 'expired',
    );
  }
  if (!inForce || !expirationDate || !sourceCheckedOn) return done('unknown');
  const oldestUsableRead = floridaDate(new Date(now.getTime() - MAX_SOURCE_AGE_DAYS * 86_400_000));
  if (sourceCheckedOn > today || sourceCheckedOn < oldestUsableRead) return done('unknown');
  return done('current');
}

export type CredentialCurrencyCounts = {
  total: number;
  current: number;
  renewalVerificationRequired: number;
  expired: number;
  notInForce: number;
  unknown: number;
};

/** Public counts. Every credential lands in exactly one group, by the rule above. */
export function countCredentialCurrency(
  currencies: Iterable<CredentialCurrency>,
): CredentialCurrencyCounts {
  const counts: CredentialCurrencyCounts = {
    total: 0,
    current: 0,
    renewalVerificationRequired: 0,
    expired: 0,
    notInForce: 0,
    unknown: 0,
  };
  for (const currency of currencies) {
    counts.total += 1;
    if (currency === 'renewal_verification_required') counts.renewalVerificationRequired += 1;
    else if (currency === 'not_in_force') counts.notInForce += 1;
    else counts[currency] += 1;
  }
  return counts;
}

/** Order and wording of the groups wherever counts are shown. */
export const CREDENTIAL_COUNT_GROUPS = [
  { key: 'current', label: 'Current as of last source check' },
  { key: 'renewalVerificationRequired', label: 'Term ended, renewal needs verification' },
  { key: 'expired', label: 'Expired' },
  { key: 'notInForce', label: 'Other status reported by the source' },
  { key: 'unknown', label: 'Not confirmed' },
] as const satisfies ReadonlyArray<{ key: keyof CredentialCurrencyCounts; label: string }>;

/** "May 31, 2027" */
export function credentialDateLabel(date: string | null): string | null {
  if (!date) return null;
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/** Status line for a credential, for example noun = "County moving permit". */
export function credentialStatusLabel(
  result: CredentialCurrencyResult,
  noun: string,
  reportedStatus?: string | null,
): string {
  const expires = credentialDateLabel(result.expirationDate);
  switch (result.currency) {
    case 'current':
      return `${noun} current as of last source check`;
    case 'expired':
      return expires ? `${noun} expired ${expires}` : `${noun} expired`;
    case 'renewal_verification_required':
      return `Recorded term ended ${expires}. Renewal needs verification`;
    case 'not_in_force':
      return `${noun} reported by the source as: ${(reportedStatus ?? '').trim()}`;
    default:
      return `${noun} status not confirmed`;
  }
}
