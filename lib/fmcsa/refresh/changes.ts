import { verifiedComplaintCount } from '@/lib/fmcsa/complaint-evidence';
import type { CompanyRefreshRow, FieldChange } from '@/lib/fmcsa/refresh/types';
import type { FmcsaCarrierSnapshot } from '@/lib/fmcsa/refresh/types';

function severityForField(field: string, oldVal: string | null, newVal: string | null) {
  if (field === 'out_of_service' && newVal === 'true') return 'critical' as const;
  if (field === 'authority_active' && oldVal === 'true' && newVal === 'false') return 'critical' as const;
  if (field === 'fmcsa_safety_rating') {
    if (newVal === 'Unsatisfactory') return 'critical' as const;
    if (newVal === 'Conditional' && oldVal === 'Satisfactory') return 'warning' as const;
  }
  if (field === 'revocation_date' && newVal) return 'critical' as const;
  if (field === 'complaints_last_12m' && oldVal !== null) {
    const oldN = Number(oldVal);
    const newN = Number(newVal ?? 0);
    if (newN > oldN + 5) return 'warning' as const;
  }
  return 'info' as const;
}

export function detectFieldChanges(
  before: CompanyRefreshRow,
  snapshot: FmcsaCarrierSnapshot,
  dataHash: string
): FieldChange[] {
  const verifiedComplaints = verifiedComplaintCount(snapshot);
  const complaintValue =
    snapshot.complaintEvidence?.status === 'unavailable'
      ? null
      : verifiedComplaints ?? snapshot.complaintsLast12m;
  const next = {
    fmcsa_safety_rating: snapshot.safetyRating,
    // An unknown observation is not a change.
    ...(snapshot.authorityActive === null ? {} : { authority_active: String(snapshot.authorityActive) }),
    ...(snapshot.outOfService === null ? {} : { out_of_service: String(snapshot.outOfService) }),
    ...(complaintValue == null
      ? {}
      : {
          complaints_last_12m: String(complaintValue),
          fmcsa_complaints: String(complaintValue),
        }),
    revocation_date: snapshot.revocationDate ?? '',
    data_hash: dataHash,
    fmcsa_legal_name: snapshot.legalName ?? '',
  };

  const storedComplaints = before.complaints_last_12m ?? before.fmcsa_complaints ?? null;
  const prev: Record<string, string | null> = {
    fmcsa_safety_rating: before.fmcsa_safety_rating ?? 'Not Rated',
    authority_active: before.authority_active == null ? null : String(before.authority_active),
    out_of_service: before.out_of_service == null ? null : String(before.out_of_service),
    complaints_last_12m: storedComplaints === null ? null : String(storedComplaints),
    fmcsa_complaints: before.fmcsa_complaints == null ? null : String(before.fmcsa_complaints),
    revocation_date: before.revocation_date ?? '',
    data_hash: before.data_hash ?? '',
    fmcsa_legal_name: '',
  };

  const changes: FieldChange[] = [];

  for (const [field, newValue] of Object.entries(next)) {
    const oldValue = prev[field] ?? null;
    if (oldValue === newValue) continue;
    if (field === 'data_hash') continue;
    changes.push({
      field,
      oldValue,
      newValue,
      severity: severityForField(field, oldValue, newValue),
    });
  }

  return changes;
}