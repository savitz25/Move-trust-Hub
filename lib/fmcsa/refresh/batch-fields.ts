import {
  deriveUsdotStatus,
  extractEntityType,
  extractPowerUnits,
  formatAuthorityStatus,
} from '@/lib/fmcsa/carrier-fields';
import {
  formatEntityTypeLabel,
  resolveEntityTypeFromFmcsaRaw,
} from '@/lib/fmcsa/entity-type-display';
import type { CompanyRefreshRow, FieldChange } from '@/lib/fmcsa/refresh/types';
import { verifiedComplaintCount } from '@/lib/fmcsa/complaint-evidence';
import type { FmcsaCarrierSnapshot } from '@/lib/fmcsa/refresh/types';

export type FmcsaDisplayFields = {
  entityType: string | null;
  usdotStatus: string | null;
  powerUnits: string | null;
  mcNumber: string | null;
  authorityStatus: string | null;
  safetyRating: string | null;
  complaintsLast12m: string | null;
};

function asCarrier(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
}

function formatMc(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, '');
  return digits ? digits : null;
}

export function extractDisplayFieldsFromRow(
  company: CompanyRefreshRow
): FmcsaDisplayFields {
  const carrier = asCarrier(company.fmcsa_raw);
  const storedComplaints = company.complaints_last_12m ?? company.fmcsa_complaints;

  return {
    entityType: carrier
      ? formatEntityTypeLabel(extractEntityType(carrier))
      : null,
    usdotStatus: carrier
      ? deriveUsdotStatus(carrier)
      : company.out_of_service
        ? 'OUT OF SERVICE'
        : null,
    powerUnits:
      carrier && extractPowerUnits(carrier) !== null
        ? String(extractPowerUnits(carrier))
        : null,
    mcNumber: formatMc(company.mc_number),
    authorityStatus: carrier ? formatAuthorityStatus(carrier) : null,
    safetyRating: company.fmcsa_safety_rating ?? 'Not Rated',
    complaintsLast12m: storedComplaints == null ? null : String(storedComplaints),
  };
}

export function extractDisplayFieldsFromSnapshot(
  snapshot: FmcsaCarrierSnapshot
): FmcsaDisplayFields {
  const carrier = snapshot.raw;

  return {
    entityType: resolveEntityTypeFromFmcsaRaw(carrier),
    usdotStatus: deriveUsdotStatus(carrier),
    powerUnits:
      extractPowerUnits(carrier) !== null
        ? String(extractPowerUnits(carrier))
        : null,
    mcNumber: formatMc(snapshot.mcNumber ?? null),
    authorityStatus: formatAuthorityStatus(carrier),
    safetyRating: snapshot.safetyRating,
    complaintsLast12m:
      snapshot.complaintEvidence?.status === 'unavailable'
        ? null
        : verifiedComplaintCount(snapshot) != null
          ? String(verifiedComplaintCount(snapshot))
          : snapshot.complaintsLast12m == null
            ? null
            : String(snapshot.complaintsLast12m),
  };
}

function severityForBatchField(
  field: string,
  oldVal: string | null,
  newVal: string | null
) {
  if (field === 'usdotStatus' && newVal === 'OUT OF SERVICE') return 'critical' as const;
  if (field === 'safetyRating') {
    if (newVal === 'Unsatisfactory') return 'critical' as const;
    if (newVal === 'Conditional' && oldVal === 'Satisfactory') return 'warning' as const;
  }
  if (field === 'complaintsLast12m' && oldVal !== null) {
    const oldN = Number(oldVal);
    const newN = Number(newVal ?? 0);
    if (newN > oldN + 5) return 'warning' as const;
  }
  return 'info' as const;
}

const DISPLAY_FIELD_LABELS: Record<keyof FmcsaDisplayFields, string> = {
  entityType: 'entity_type',
  usdotStatus: 'usdot_status',
  powerUnits: 'power_units',
  mcNumber: 'mc_number',
  authorityStatus: 'authority_status',
  safetyRating: 'fmcsa_safety_rating',
  complaintsLast12m: 'complaints_last_12m',
};

export function detectBatchFieldChanges(
  before: CompanyRefreshRow,
  snapshot: FmcsaCarrierSnapshot
): FieldChange[] {
  const prev = extractDisplayFieldsFromRow(before);
  const next = extractDisplayFieldsFromSnapshot(snapshot);
  const changes: FieldChange[] = [];

  for (const key of Object.keys(DISPLAY_FIELD_LABELS) as (keyof FmcsaDisplayFields)[]) {
    const field = DISPLAY_FIELD_LABELS[key];
    const oldValue = prev[key];
    const newValue = next[key];
    if (oldValue === newValue) continue;
    // A complaints lookup that gave no count is not a change to the stored count.
    if (key === 'complaintsLast12m' && newValue === null) continue;
    changes.push({
      field,
      oldValue,
      newValue,
      severity: severityForBatchField(field, oldValue, newValue),
    });
  }

  // An unknown observation is not a change.
  const flags = [
    { field: 'authority_active', before: before.authority_active, after: snapshot.authorityActive, critical: false },
    { field: 'out_of_service', before: before.out_of_service, after: snapshot.outOfService, critical: true },
  ];
  for (const { field, before: stored, after, critical } of flags) {
    if (after === null || after === stored) continue;
    const alarming = critical ? after === true : stored === true && after === false;
    changes.push({
      field,
      oldValue: stored == null ? null : String(stored),
      newValue: String(after),
      severity: alarming ? 'critical' : 'info',
    });
  }

  return changes;
}
