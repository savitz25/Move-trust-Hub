import type { FmcsaEnrichedFields, UsdotStatusLabel } from '@/lib/fmcsa/preview-types';
import type { FmcsaCarrierSnapshot } from '@/lib/fmcsa/refresh/types';
import type { FmcsaSuggestionPreview } from '@/lib/suggestions/types';

export type { UsdotStatusLabel } from '@/lib/fmcsa/preview-types';

export type FmcsaBuiltPreview = FmcsaEnrichedFields & {
  legalName?: string;
  dbaName?: string;
  physicalAddress?: string;
  phone?: string;
  usdot?: string;
  mcNumber?: string;
  authorityStatus?: string;
  statusCode?: string;
  supplementalAuthorityStatus?: string;
  supplementalAuthorityType?: 'carrier' | 'broker' | 'unknown';
  commonAuthorityStatus?: string;
  contractAuthorityStatus?: string;
  brokerAuthorityStatus?: string;
  allowedToOperate?: string;
  safetyRating?: string;
  outOfService?: string;
  source: 'fmcsa_api' | 'directory' | 'none';
};

export type FmcsaAddressParts = {
  street: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  combined: string | null;
};

export type FmcsaSupplementalData = {
  cargoCarried: unknown[];
  operationClassification: unknown[];
  authority: unknown[];
  oos: unknown[];
};

type CarrierLike = Record<string, unknown>;

function asRecord(value: unknown): CarrierLike | null {
  return value && typeof value === 'object' ? (value as CarrierLike) : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stringOrNull(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  return String(value);
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function decodeAuthorityCode(code: string): string {
  const c = code.trim().toUpperCase();
  if (c === 'A' || c === 'ACTIVE') return 'Active';
  if (c === 'I' || c === 'INACTIVE') return 'Inactive';
  if (c === 'N' || c === 'NONE') return 'None';
  return code;
}

/** FMCSA out-of-service order on a QCMobile carrier payload. Not a USDOT registration status. */
export function hasFmcsaOutOfServiceOrder(carrier: CarrierLike | null | undefined): boolean {
  if (!carrier) return false;
  const supplemental = asRecord(carrier._supplemental);
  const oosRows = asArray(supplemental?.oos);
  const hasOosRow = oosRows.some((row) => {
    const oos = asRecord(asRecord(row)?.oos) ?? asRecord(row);
    return Boolean(oos?.oosDate ?? oos?.outOfServiceDate);
  });
  return Boolean(carrier.oosDate) || carrier.outOfService === 'Y' || hasOosRow;
}

/**
 * Census USDOT registration from QCMobile `statusCode`.
 * A = active registration, I = inactive registration.
 * `allowedToOperate` and for-hire authority codes are different facts and are not read here.
 * Any other value, including Pending or a missing field, is not active or inactive.
 */
export function deriveUsdotRegistrationStatus(
  carrier: CarrierLike | null | undefined
): 'ACTIVE' | 'INACTIVE' | null {
  if (!carrier || !Object.prototype.hasOwnProperty.call(carrier, 'statusCode')) return null;
  const code = String(carrier.statusCode ?? '').trim().toUpperCase();
  if (code === 'A' || code === 'ACTIVE') return 'ACTIVE';
  if (code === 'I' || code === 'INACTIVE') return 'INACTIVE';
  return null;
}

export function deriveUsdotStatus(carrier: CarrierLike): UsdotStatusLabel | null {
  if (hasFmcsaOutOfServiceOrder(carrier)) {
    return 'OUT OF SERVICE';
  }

  if (deriveUsdotRegistrationStatus(carrier) === 'INACTIVE') {
    return 'INACTIVE';
  }

  const allowed = String(carrier.allowedToOperate ?? carrier.allowToOperate ?? '')
    .trim()
    .toUpperCase();
  if (allowed === 'Y') return 'ACTIVE';
  if (allowed === 'N') return 'INACTIVE';
  return null;
}

function isActiveAuthorityCode(code: string | null | undefined): boolean {
  if (!code) return false;
  const normalized = code.trim().toUpperCase();
  return normalized === 'A' || normalized === 'ACTIVE';
}

export type OperatingAuthorityStatus = 'ACTIVE' | 'INACTIVE' | 'NONE';

/** For-hire operating authority from common, contract, and broker authority codes. */
export function deriveOperatingAuthorityStatus(
  carrier: CarrierLike | null | undefined
): OperatingAuthorityStatus {
  if (!carrier) return 'NONE';
  const codes = [
    carrier.commonAuthorityStatus,
    carrier.contractAuthorityStatus,
    carrier.brokerAuthorityStatus,
  ]
    .map((value) => String(value ?? '').trim().toUpperCase())
    .filter(Boolean);
  if (codes.some((code) => isActiveAuthorityCode(code))) return 'ACTIVE';
  if (codes.some((code) => code === 'I' || code === 'INACTIVE')) return 'INACTIVE';
  return 'NONE';
}

/** Infer entity type from active FMCSA authority when census type is absent. */
export function deriveEntityTypeFromAuthority(carrier: CarrierLike): string | null {
  const common = isActiveAuthorityCode(stringOrNull(carrier.commonAuthorityStatus));
  const contract = isActiveAuthorityCode(stringOrNull(carrier.contractAuthorityStatus));
  const broker = isActiveAuthorityCode(stringOrNull(carrier.brokerAuthorityStatus));

  const hasCarrierAuthority = common || contract;
  if (hasCarrierAuthority && broker) return 'Carrier/Broker';
  if (broker) return 'Broker';
  if (hasCarrierAuthority) return 'Carrier';
  return null;
}

export function extractEntityType(carrier: CarrierLike): string | null {
  const census = asRecord(carrier.censusTypeId);
  const fromCensus =
    stringOrNull(census?.censusTypeDesc) ??
    stringOrNull(census?.censusType) ??
    stringOrNull(carrier.entityType) ??
    null;

  if (fromCensus) return fromCensus;
  return deriveEntityTypeFromAuthority(carrier);
}

export function buildAddressParts(carrier: CarrierLike): FmcsaAddressParts {
  const street = stringOrNull(carrier.phyStreet);
  const city = stringOrNull(carrier.phyCity);
  const state = stringOrNull(carrier.phyState ?? carrier.phyStateCode);
  const zip = stringOrNull(carrier.phyZipcode ?? carrier.phyZip);
  const combined = [street, city, state, zip].filter(Boolean).join(', ') || null;
  return { street, city, state, zip, combined };
}

export function extractCarrierOperation(carrier: CarrierLike): string | null {
  const op = asRecord(carrier.carrierOperation);
  const fromCarrier = stringOrNull(op?.carrierOperationDesc);

  const supplemental = asRecord(carrier._supplemental);
  const opRows = asArray(supplemental?.operationClassification);
  const fromSupplemental = opRows
    .map((row) => {
      const rec = asRecord(row);
      return (
        stringOrNull(rec?.operationClassDesc) ??
        stringOrNull(asRecord(rec?.id)?.operationClassDesc)
      );
    })
    .filter(Boolean) as string[];

  if (fromCarrier && fromSupplemental.length) {
    const merged = [fromCarrier, ...fromSupplemental.filter((d) => d !== fromCarrier)];
    return merged.join(', ');
  }

  if (fromCarrier) return fromCarrier;
  if (fromSupplemental.length) return fromSupplemental.join(', ');
  return null;
}

export function extractCargoCarried(carrier: CarrierLike): string | null {
  const supplemental = asRecord(carrier._supplemental);
  const rows = asArray(supplemental?.cargoCarried);
  const labels = rows
    .map((row) => {
      const rec = asRecord(row);
      return (
        stringOrNull(rec?.cargoClassDesc) ??
        stringOrNull(asRecord(rec?.id)?.cargoClassDesc)
      );
    })
    .filter(Boolean) as string[];

  if (labels.length) return labels.join(', ');

  const inline = carrier.cargoCarried;
  if (Array.isArray(inline)) {
    const inlineLabels = inline
      .map((row) => stringOrNull(asRecord(row)?.cargoClassDesc))
      .filter(Boolean) as string[];
    if (inlineLabels.length) return inlineLabels.join(', ');
  }

  return null;
}

export function extractMcs150Mileage(carrier: CarrierLike): string | null {
  const candidates = [
    carrier.mcs150Mileage,
    carrier.mcs150mileage,
    carrier.annualMileage,
    carrier.totalMileage,
    carrier.mileage,
  ];

  for (const value of candidates) {
    const n = numberOrNull(value);
    if (n !== null) return n.toLocaleString('en-US');
    const s = stringOrNull(value);
    if (s) return s;
  }

  return null;
}

export function formatAuthorityStatus(carrier: CarrierLike): string | null {
  const parts: string[] = [];
  const common = stringOrNull(carrier.commonAuthorityStatus);
  const contract = stringOrNull(carrier.contractAuthorityStatus);
  const broker = stringOrNull(carrier.brokerAuthorityStatus);

  if (common) parts.push(`Common: ${decodeAuthorityCode(common)}`);
  if (contract) parts.push(`Contract: ${decodeAuthorityCode(contract)}`);
  if (broker) parts.push(`Broker: ${decodeAuthorityCode(broker)}`);

  if (parts.length) return parts.join(' · ');

  const supplemental = asRecord(carrier._supplemental);
  const authorityRows = asArray(supplemental?.authority);
  const authLabels = authorityRows
    .map((row) => {
      const auth = asRecord(asRecord(row)?.carrierAuthority) ?? asRecord(row);
      if (!auth) return null;
      const label = stringOrNull(auth.authority);
      const prefix = stringOrNull(auth.prefix);
      const docket = stringOrNull(auth.docketNumber);
      if (label && docket) return `${prefix ?? ''}${docket}: ${label}`;
      return label;
    })
    .filter(Boolean) as string[];

  return authLabels.length ? authLabels.join(' · ') : null;
}

function supplementalAuthorityEvidence(carrier: CarrierLike): {
  text: string | null;
  type: 'carrier' | 'broker' | 'unknown';
} {
  const supplemental = asRecord(carrier._supplemental);
  const rows = asArray(supplemental?.authority);
  const labels: string[] = [];
  let sawBroker = false;
  let sawCarrier = false;

  for (const row of rows) {
    const auth = asRecord(asRecord(row)?.carrierAuthority) ?? asRecord(row);
    if (!auth) continue;
    const label = stringOrNull(auth.authority ?? auth.status);
    if (!label) continue;
    const prefix = stringOrNull(auth.prefix);
    const docket = stringOrNull(auth.docketNumber);
    labels.push(docket ? `${prefix ?? ''}${docket}: ${label}` : label);
    const kind = String(
      auth.authorityType ?? auth.authorityTypeDesc ?? auth.entityType ?? auth.type ?? ''
    ).toUpperCase();
    if (kind.includes('BROKER')) sawBroker = true;
    if (kind.includes('CARRIER') || kind.includes('COMMON') || kind.includes('CONTRACT')) {
      sawCarrier = true;
    }
  }

  return {
    text: labels.length ? labels.join(' · ') : null,
    type: sawBroker && !sawCarrier ? 'broker' : sawCarrier ? 'carrier' : 'unknown',
  };
}

export function buildDerivedAuthorityStatus(
  snapshot: FmcsaCarrierSnapshot | null,
  carrier: CarrierLike
): string | null {
  const formatted = formatAuthorityStatus(carrier);
  if (formatted) return formatted;

  if (snapshot) {
    if (snapshot.authorityActive) return 'Active';
    if (snapshot.allowedToOperate === true) return 'Registered';
    if (snapshot.allowedToOperate === false) return 'Inactive';
    return null;
  }

  const allowed = String(carrier.allowedToOperate ?? '').trim().toUpperCase();
  if (allowed === 'Y') return 'Active';
  if (allowed) return allowed;
  return null;
}

export function extractPowerUnits(carrier: CarrierLike): number | null {
  return numberOrNull(carrier.totalPowerUnits ?? carrier.passengerVehicle);
}

export function fmcsaPreviewFromSnapshot(snapshot: FmcsaCarrierSnapshot): FmcsaBuiltPreview {
  const carrier = snapshot.raw;
  const address = buildAddressParts(carrier);
  const supplementalAuthority = supplementalAuthorityEvidence(carrier);
  const entityType = extractEntityType(carrier);
  const supplementalType =
    supplementalAuthority.type !== 'unknown'
      ? supplementalAuthority.type
      : /broker/i.test(entityType ?? '') && !/carrier/i.test(entityType ?? '')
        ? 'broker'
        : supplementalAuthority.text
          ? 'carrier'
          : 'unknown';

  return {
    legalName: snapshot.legalName,
    dbaName: snapshot.dbaName,
    physicalAddress: address.combined ?? undefined,
    addressStreet: address.street ?? undefined,
    addressCity: address.city ?? undefined,
    addressState: address.state ?? undefined,
    addressZip: address.zip ?? undefined,
    phone: stringOrNull(carrier.telephone) ?? undefined,
    usdot: snapshot.dotNumber?.replace(/\D/g, '') || undefined,
    mcNumber: snapshot.mcNumber,
    entityType: entityType ?? undefined,
    usdotStatus: deriveUsdotStatus(carrier) ?? undefined,
    statusCode: stringOrNull(carrier.statusCode) ?? undefined,
    powerUnits: extractPowerUnits(carrier) ?? undefined,
    carrierOperation: extractCarrierOperation(carrier) ?? undefined,
    cargoCarried: extractCargoCarried(carrier) ?? undefined,
    mcs150Mileage: extractMcs150Mileage(carrier) ?? undefined,
    authorityStatus: buildDerivedAuthorityStatus(snapshot, carrier) ?? undefined,
    commonAuthorityStatus: stringOrNull(carrier.commonAuthorityStatus) ?? undefined,
    contractAuthorityStatus: stringOrNull(carrier.contractAuthorityStatus) ?? undefined,
    brokerAuthorityStatus: stringOrNull(carrier.brokerAuthorityStatus) ?? undefined,
    supplementalAuthorityStatus: supplementalAuthority.text ?? undefined,
    supplementalAuthorityType: supplementalType,
    allowedToOperate:
      snapshot.allowedToOperate === true
        ? 'Y'
        : snapshot.allowedToOperate === false
          ? 'N'
          : undefined,
    safetyRating: snapshot.safetyRating,
    outOfService: snapshot.outOfService ? 'Yes' : undefined,
    source: 'fmcsa_api',
  };
}

export function fmcsaPreviewToSuggestionPreview(
  preview: FmcsaBuiltPreview,
  displayNumber: string,
  usdot: string | null,
  mcNumber: string | null
): FmcsaSuggestionPreview {
  return {
    displayNumber,
    usdot,
    mcNumber,
    legalName: preview.legalName ?? null,
    dbaName: preview.dbaName ?? null,
    headquarters: preview.physicalAddress ?? null,
    addressStreet: preview.addressStreet ?? null,
    addressCity: preview.addressCity ?? null,
    addressState: preview.addressState ?? null,
    addressZip: preview.addressZip ?? null,
    phone: preview.phone ?? null,
    entityType: preview.entityType ?? null,
    usdotStatus: preview.usdotStatus ?? null,
    powerUnits: preview.powerUnits ?? null,
    carrierOperation: preview.carrierOperation ?? null,
    cargoCarried: preview.cargoCarried ?? null,
    mcs150Mileage: preview.mcs150Mileage ?? null,
    authorityStatus: preview.authorityStatus ?? null,
    safetyRating: preview.safetyRating ?? null,
    allowedToOperate: preview.allowedToOperate ?? null,
  };
}

export function formatCargoCarriedList(rows: unknown[]): string | null {
  const labels = rows
    .map((row) => stringOrNull(asRecord(row)?.cargoClassDesc))
    .filter(Boolean) as string[];
  return labels.length ? labels.join(', ') : null;
}

export function formatOperationClassificationList(rows: unknown[]): string | null {
  const labels = rows
    .map((row) => stringOrNull(asRecord(row)?.operationClassDesc))
    .filter(Boolean) as string[];
  return labels.length ? labels.join(', ') : null;
}
