import {
  CREDENTIAL_COUNT_GROUPS,
  type CredentialCurrencyCounts,
} from '@/lib/credentials/credential-currency';

const number = new Intl.NumberFormat('en-US');

/** Every stored credential in exactly one group. The groups add up to the total. */
export function CredentialCountBreakdown({
  counts,
  totalLabel,
}: {
  counts: CredentialCurrencyCounts;
  totalLabel: string;
}) {
  return (
    <dl className="mt-3 space-y-1 text-sm" data-credential-count-total={counts.total}>
      {CREDENTIAL_COUNT_GROUPS.map((group) => (
        <div key={group.key} className="flex justify-between gap-3">
          <dt>{group.label}</dt>
          <dd className="font-medium tabular-nums">{number.format(counts[group.key])}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-3 border-t border-border pt-1">
        <dt>{totalLabel}</dt>
        <dd className="font-medium tabular-nums">{number.format(counts.total)}</dd>
      </div>
    </dl>
  );
}
