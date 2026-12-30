/**
 * Single authoritative regulatory-evidence resolver.
 *
 * Every consumer-facing surface must read identity, authority, role, insurance,
 * fleet, safety, and freshness from this module so two surfaces cannot disagree
 * about the same mover on the same evidence date.
 *
 * Precedence (never fabricate):
 * 1. Reviewed SAFER snapshot for this business: matching USDOT and the listing name is the
 *    snapshot's legal name or DBA (another business on the same USDOT gets none)
 * 2. The SAFER household-goods audit for this row (saferHhgAudit* fields), when it was looked
 *    up no earlier than the stored census check. It confirms authority only for
 *    authorized_hhg_mover and broker_hhg_only; other categories only withdraw a claim.
 * 3. Matched companies.fmcsa_raw: a carrier record that names this USDOT. A failed-lookup
 *    object or another USDOT's record is not matched.
 * 4. Stored top-level columns
 *
 * Authority follows interstate-authority.ts: a stored flag, check date or raw object never
 * establishes current authority alone.
 *
 * Missing evidence stays Unknown / Needs confirmation. This module does not
 * score, rank, or recommend movers.
 */

import type { Company, ServiceType } from '@/types';
import type { AssociationIntegrity } from '@/lib/fmcsa/association-integrity';
import {
  extractEntityType,
  extractPowerUnits,
  formatAuthorityStatus,
  deriveOperatingAuthorityStatus,
} from '@/lib/fmcsa/carrier-fields';
import { formatEntityTypeLabel } from '@/lib/fmcsa/entity-type-display';
import {
  findReviewedSaferSnapshot,
  findReviewedSaferSnapshotForListing,
} from '@/lib/fmcsa/reviewed-safer-snapshots';
import { fmcsaRecordAuthority, matchedFmcsaCarrierRecord } from '@/lib/fmcsa/interstate-authority';
import {
  extractLegalFromFmcsaRaw,
  fmcsaRawBelongsToCanonicalUsdot,
} from '@/lib/companies/public-display-name';
import { buildFmcsaSaferUrl, normalizeUsdot } from '@/lib/trust/license-verification';
import type { ResearchRole } from '@/lib/company/research-profile';

export type EvidenceSource =
  | 'reviewed_safer_snapshot'
  | 'fmcsa_raw'
  | 'stored_columns'
  | 'none';

export type SafetyRatingLabel = Company['fmcsaSafetyRating'];

export type InsuranceFiling = {
  kind: 'bipd' | 'cargo' | 'bond';
  label: string;
  onFile: string;
};

export type RegulatoryEvidence = {
  usdot: string | null;
  mcDigits: string;
  mcFormatted: string | null;
  withheldStoredMc: string | null;
  legalName: string | null;
  dbaName: string | null;
  role: ResearchRole;
  entityType: string | null;
  interstateHhgAuthority:
    | 'current'
    | 'not_current'
    | 'unknown'
    | 'broker_record'
    | 'intrastate'
    | 'inactive';
  interstateHhgAuthorityLabel: string;
  interstateHhgAuthorityDetail: string;
  /** Service-coverage copy the SAFER audit requires, or null to keep the stored coverage. */
  saferAuditCoverage: string | null;
  /**
   * Out-of-service and USDOT status under the evidence that governs. The stored values, unless a
   * fresh identity-matched SAFER audit reports the USDOT ACTIVE with no order (clears a
   * superseded flag) or reports an out-of-service order (sets it).
   */
  outOfService: boolean | null;
  usdotStatus: Company['usdotStatus'];
  serviceScope: Company['serviceScope'];
  authorityActive: boolean | null;
  authorityStatusText: string;
  operatingAuthorityText: string | null;
  safetyRating: SafetyRatingLabel;
  insuranceStatus: 'on_file' | 'needs_confirmation';
  insuranceLabel: string;
  insuranceDetail: string;
  insuranceFilings: InsuranceFiling[];
  powerUnits: number | null;
  complaintPeriodLabel: string;
  evidenceAsOf: string | null;
  evidenceAsOfLabel: string | null;
  refreshText: string;
  source: EvidenceSource;
  /** True when a stored FMCSA census payload matches this USDOT. */
  censusOnFile: boolean;
  citeSnapshot: boolean;
  saferUrl: string | null;
  snapshotAsOfLabel: string | null;
  suppressIntrastate: boolean;
  otherDockets: string[];
  roleHeadline: string | null;
  roleDetail: string | null;
};

export type RegulatoryEvidenceInput = {
  id?: string | null;
  /** Listing name, for the reviewed-snapshot identity check. */
  name?: string | null;
  usdotNumber?: string | null;
  mcNumber?: string | null;
  fmcsaLegalName?: string | null;
  dbaName?: string | null;
  entityType?: string | null;
  services?: Array<string | ServiceType> | null;
  serviceScope?: Company['serviceScope'];
  authorityActive?: boolean | null;
  outOfService?: boolean | null;
  fmcsaLastChecked?: string | null;
  fmcsaSafetyRating?: string | null;
  powerUnits?: number | null;
  fmcsaRaw?: Record<string, unknown> | null;
  identifierIntegrity?: AssociationIntegrity | null;
  usdotStatus?: string | null;
  /** Public DTO may carry the server-resolved value after `fmcsaRaw` is stripped. */
  interstateHhgAuthority?: RegulatoryEvidence['interstateHhgAuthority'] | null;
  /** SAFER household-goods audit for this row's own USDOT (mapCompanyRow resolves it). */
  saferHhgAuditCategory?: string | null;
  saferHhgAuditOutOfService?: boolean | null;
  saferHhgAuditLookedUpAt?: string | null;
  /** SAFER USDOT status the audit recorded (server-side). */
  saferHhgAuditUsdotStatus?: string | null;
};

export const SAFER_AUDIT_COVERAGE = {
  notAuthorized: 'No active operating authority on SAFER — confirm with FMCSA before booking',
  outOfService: 'Out-of-service order on SAFER — confirm with FMCSA before booking',
  generalFreight: 'General freight authority only on SAFER — household-goods authority not listed',
  forwarder: 'Household-goods freight forwarder on SAFER — arranges moves; carrier authority not listed',
} as const;

type SaferAuditDecision = {
  category: string;
  outOfService: boolean;
  /** SAFER explicitly reported the USDOT ACTIVE, with no out-of-service order. */
  reportsActive: boolean;
  checkedLabel: string;
};

/**
 * The audit decides only when it is at least as recent as the stored census check, so a later
 * FMCSA refresh takes over again. No audit, an unverified one, or an older one: null.
 */
function freshSaferAudit(input: RegulatoryEvidenceInput): SaferAuditDecision | null {
  const category = (input.saferHhgAuditCategory ?? '').trim().toLowerCase();
  if (!category || category === 'unverified' || category === 'unclassified') return null;
  const lookedUp = input.saferHhgAuditLookedUpAt ? Date.parse(input.saferHhgAuditLookedUpAt) : NaN;
  if (Number.isNaN(lookedUp)) return null;
  const checked = input.fmcsaLastChecked ? Date.parse(input.fmcsaLastChecked) : NaN;
  if (!Number.isNaN(checked) && checked > lookedUp) return null;
  const outOfService = input.saferHhgAuditOutOfService === true;
  return {
    category,
    outOfService,
    reportsActive:
      !outOfService && /^active$/i.test((input.saferHhgAuditUsdotStatus ?? '').trim()),
    checkedLabel: formatObservedDay(input.saferHhgAuditLookedUpAt) ?? 'an unrecorded date',
  };
}

type CarrierLike = Record<string, unknown>;

function asRecord(value: unknown): CarrierLike | null {
  return value && typeof value === 'object' ? (value as CarrierLike) : null;
}

function stringOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
}

function usdotDigits(value: string | null | undefined): string {
  return normalizeUsdot(value ?? '');
}

function mcDigitGroups(value: string | null | undefined): string[] {
  if (!value?.trim()) return [];
  return value
    .split(/[^0-9]+/)
    .map((part) => part.replace(/^0+/, ''))
    .filter((part) => part.length > 0);
}

function formatUtcDay(isoDate: string): string {
  const parsed = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate.slice(0, 10);
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatObservedDay(iso: string | null | undefined): string | null {
  if (!iso?.trim()) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Unwrap QCMobile / stored census payloads to the carrier object. */
export function unwrapFmcsaCarrier(raw: unknown): CarrierLike | null {
  const root = asRecord(raw);
  if (!root) return null;
  const nestedCarrier = asRecord(root.carrier);
  if (nestedCarrier) return nestedCarrier;
  const content = asRecord(root.content);
  const contentCarrier = asRecord(content?.carrier);
  if (contentCarrier) return contentCarrier;
  return root;
}


function matchedRaw(
  raw: unknown,
  usdot: string | null | undefined,
): CarrierLike | null {
  if (!raw || typeof raw !== 'object') return null;
  if (!fmcsaRawBelongsToCanonicalUsdot(raw, usdot)) return null;
  // The carrier record must name this USDOT. A failed lookup stores no carrier record.
  return matchedFmcsaCarrierRecord(raw, usdot);
}

function isActiveAuthorityCode(code: string | null | undefined): boolean {
  if (!code) return false;
  const normalized = code.trim().toUpperCase();
  return normalized === 'A' || normalized === 'ACTIVE';
}

function normalizedFlag(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

/**
 * Matched census can mark a USDOT inactive even when stored columns or
 * operating-authority codes are stale. Registration status and allowed-to-operate
 * are read from the unwrapped carrier and, if needed, the root payload.
 */
export function matchedRawIndicatesInactiveUsdot(
  raw: unknown,
  carrier: CarrierLike | null,
): boolean {
  const root = asRecord(raw);
  const records = [carrier, root].filter((row): row is CarrierLike => Boolean(row));
  for (const row of records) {
    const status = normalizedFlag(row.statusCode);
    if (status === 'I' || status === 'INACTIVE') return true;
    const allowed = normalizedFlag(row.allowedToOperate ?? row.allowToOperate);
    if (allowed === 'N' || allowed === 'NO') return true;
  }
  return false;
}

function inactiveUsdotStatusText(raw: unknown, carrier: CarrierLike | null): string {
  const root = asRecord(raw);
  const records = [carrier, root].filter((row): row is CarrierLike => Boolean(row));
  for (const row of records) {
    const status = normalizedFlag(row.statusCode);
    if (status === 'I' || status === 'INACTIVE') {
      return 'USDOT registration inactive';
    }
  }
  return 'USDOT not allowed to operate';
}

/** Display label for an inactive census USDOT. `statusCode` I wins over allowed-to-operate. */
export function inactiveUsdotRegistrationLabel(
  raw: unknown,
  carrier: CarrierLike | null = unwrapFmcsaCarrier(raw),
): 'Inactive' | 'Not Authorized' | null {
  if (!matchedRawIndicatesInactiveUsdot(raw, carrier)) return null;
  const root = asRecord(raw);
  const records = [carrier, root].filter((row): row is CarrierLike => Boolean(row));
  for (const row of records) {
    const status = normalizedFlag(row.statusCode);
    if (status === 'I' || status === 'INACTIVE') return 'Inactive';
  }
  return 'Not Authorized';
}

export function decodeSafetyRating(
  value: string | null | undefined,
): SafetyRatingLabel | null {
  const raw = (value ?? '').trim();
  if (!raw) return null;
  const upper = raw.toUpperCase();
  if (upper === 'U' || /\bunsatisfactory\b/i.test(raw)) return 'Unsatisfactory';
  if (upper === 'S' || /\bsatisfactory\b/i.test(raw)) return 'Satisfactory';
  if (upper === 'C' || /\bconditional\b/i.test(raw)) return 'Conditional';
  if (
    upper === 'N' ||
    upper === 'NONE' ||
    /not\s*rated/i.test(raw) ||
    upper === 'NOTRATED'
  ) {
    return 'Not Rated';
  }
  return null;
}

function safetyFromRaw(carrier: CarrierLike | null): SafetyRatingLabel | null {
  if (!carrier) return null;
  return (
    decodeSafetyRating(stringOrNull(carrier.safetyRating)) ??
    decodeSafetyRating(stringOrNull(carrier.safety_rating))
  );
}

function dbaFromRaw(carrier: CarrierLike | null): string | null {
  if (!carrier) return null;
  return (
    stringOrNull(carrier.dbaName) ??
    stringOrNull(carrier.dba_name) ??
    stringOrNull(carrier.doingBusinessAsName)
  );
}

function mcFromRaw(carrier: CarrierLike | null): string[] {
  if (!carrier) return [];
  const direct = [
    stringOrNull(carrier.docketNumber),
    stringOrNull(carrier.mcNumber),
    stringOrNull(carrier.mc_number),
  ]
    .flatMap((value) => mcDigitGroups(value))
    .filter(Boolean);
  if (direct.length) return [...new Set(direct)];

  const supplemental = asRecord(carrier._supplemental);
  const rows = Array.isArray(supplemental?.authority) ? supplemental!.authority : [];
  const fromRows: string[] = [];
  for (const row of rows) {
    const rec = asRecord(row);
    const auth = asRecord(rec?.carrierAuthority) ?? rec;
    const prefix = stringOrNull(auth?.prefix)?.toUpperCase() ?? '';
    const docket = stringOrNull(auth?.docketNumber);
    if (!docket) continue;
    if (prefix && prefix !== 'MC') continue;
    fromRows.push(...mcDigitGroups(docket));
  }
  return [...new Set(fromRows)];
}

function operationFromRaw(carrier: CarrierLike | null): 'interstate' | 'intrastate' | null {
  if (!carrier) return null;
  const op = asRecord(carrier.carrierOperation);
  const desc = (
    stringOrNull(op?.carrierOperationDesc) ??
    stringOrNull(carrier.carrierOperation) ??
    ''
  ).toLowerCase();
  if (desc.includes('interstate')) return 'interstate';
  if (desc.includes('intrastate')) return 'intrastate';
  return null;
}

function insuranceAmountOnFile(value: unknown): string | null {
  const text = stringOrNull(value);
  if (!text) return null;
  const compact = text.replace(/[$,\s]/g, '').toUpperCase();
  if (
    compact === '0' ||
    compact === '00' ||
    compact === '000' ||
    compact === '0000' ||
    compact === '00000' ||
    compact === 'N' ||
    compact === 'NO' ||
    compact === 'NONE' ||
    compact === 'U' ||
    compact === 'UNKNOWN'
  ) {
    return null;
  }
  return formatQcMobileInsuranceDollars(text);
}

/**
 * FMCSA QCMobile reports insurance on file in thousands of dollars
 * (`750` = $750,000). Values already at or above 100,000 are treated as
 * full dollars so a preformatted amount is not multiplied again.
 */
export function formatQcMobileInsuranceDollars(value: string): string {
  const compact = value.replace(/[$,\s]/g, '');
  const amount = Number(compact);
  if (!Number.isFinite(amount) || amount <= 0) return value;
  const dollars = amount < 100_000 ? amount * 1000 : amount;
  return dollars.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  });
}

function insuranceFromRaw(carrier: CarrierLike | null): InsuranceFiling[] {
  if (!carrier) return [];
  const filings: InsuranceFiling[] = [];
  const bipd = insuranceAmountOnFile(
    carrier.bipdInsuranceOnFile ?? carrier.bipd_insurance_on_file,
  );
  const cargo = insuranceAmountOnFile(
    carrier.cargoInsuranceOnFile ?? carrier.cargo_insurance_on_file,
  );
  const bond = insuranceAmountOnFile(
    carrier.bondInsuranceOnFile ?? carrier.bond_insurance_on_file,
  );
  if (bipd) filings.push({ kind: 'bipd', label: 'BIPD', onFile: bipd });
  if (cargo) filings.push({ kind: 'cargo', label: 'Cargo', onFile: cargo });
  if (bond) filings.push({ kind: 'bond', label: 'Bond', onFile: bond });
  return filings;
}

function roleFromFlags(carrierActive: boolean, brokerActive: boolean): ResearchRole | null {
  if (carrierActive && brokerActive) return 'Carrier / Broker';
  if (brokerActive) return 'Broker';
  if (carrierActive) return 'Carrier';
  return null;
}

function roleFromStored(
  entityType: string | null | undefined,
  services: Array<string | ServiceType> | null | undefined,
): ResearchRole {
  const entity = (entityType ?? '').trim();
  if (/carrier\s*\/\s*broker/i.test(entity) || entity.toLowerCase() === 'carrier/broker') {
    return 'Carrier / Broker';
  }
  if (/^broker$/i.test(entity)) return 'Broker';
  if (/^carrier$/i.test(entity)) return 'Carrier';
  const list = Array.isArray(services) ? services.map(String) : [];
  if (list.includes('Carrier / Broker')) return 'Carrier / Broker';
  if (list.includes('Broker') && list.includes('Carrier')) return 'Carrier / Broker';
  if (list.includes('Broker') && !list.includes('Carrier')) return 'Broker';
  if (list.includes('Carrier')) return 'Carrier';
  return 'Unknown';
}

function entityTypeFromRole(role: ResearchRole): string | null {
  if (role === 'Carrier / Broker') return 'Carrier/Broker';
  if (role === 'Carrier' || role === 'Broker') return role;
  return null;
}

function snapshotRole(snapshot: NonNullable<ReturnType<typeof findReviewedSaferSnapshot>>): {
  role: ResearchRole;
  headline: string;
  detail: string;
} {
  if (snapshot.householdGoodsMotorCarrier && snapshot.householdGoodsBroker) {
    return {
      role: 'Carrier / Broker',
      headline: 'Carrier + Broker',
      detail:
        'This company holds both household-goods carrier and broker authority on the cited FMCSA SAFER snapshot. Confirm in writing whether it will haul the load itself or arrange a third-party carrier.',
    };
  }
  if (snapshot.householdGoodsBroker) {
    return {
      role: 'Broker',
      headline: 'Household-goods broker',
      detail:
        'This company arranges household-goods transportation on the cited FMCSA SAFER snapshot. Carrier authority is not listed on that snapshot.',
    };
  }
  if (snapshot.householdGoodsMotorCarrier) {
    return {
      role: 'Carrier',
      headline: 'Interstate household-goods carrier',
      detail:
        'The cited FMCSA SAFER snapshot lists motor carrier of household goods authority. Confirm the current SAFER record before booking.',
    };
  }
  return {
    role: 'Unknown',
    headline: 'Federal role not stated as household goods',
    detail:
      'The cited FMCSA SAFER snapshot does not list household-goods carrier or broker authority. The authority sentence is the operating-authority line from that snapshot.',
  };
}

function directoryRefresh(checkedAt: string | null | undefined): string {
  const label = formatObservedDay(checkedAt);
  if (!label) return 'Directory FMCSA refresh date: not yet recorded.';
  return `Directory FMCSA refresh: ${label} (UTC).`;
}

function storedRefresh(checkedAt: string | null | undefined): string {
  const label = formatObservedDay(checkedAt);
  if (!label) return 'FMCSA data not yet refreshed';
  return `Last verified ${label} (UTC)`;
}

function positivePowerUnits(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/**
 * Resolve one regulatory-evidence record for a mover.
 * Call this from every consumer surface instead of reading raw columns.
 */
export function resolveRegulatoryEvidence(
  input: RegulatoryEvidenceInput,
): RegulatoryEvidence {
  const usdot = usdotDigits(input.usdotNumber);
  const snapshot = findReviewedSaferSnapshotForListing({
    usdotNumber: input.usdotNumber,
    name: input.name,
  });
  const raw = matchedRaw(input.fmcsaRaw, input.usdotNumber);
  const saferUrl = snapshot
    ? snapshot.url
    : usdot && usdot !== '0'
      ? buildFmcsaSaferUrl(input.usdotNumber ?? '')
      : null;

  const storedMcParts = mcDigitGroups(input.mcNumber);
  const associationWithholdsMc = Boolean(input.identifierIntegrity);

  let source: EvidenceSource = 'none';
  let mcDigits = '';
  let withheldStoredMc: string | null = null;
  let legalName = stringOrNull(input.fmcsaLegalName);
  let dbaName = stringOrNull(input.dbaName);
  let role: ResearchRole = 'Unknown';
  let serviceScope: Company['serviceScope'] = input.serviceScope ?? null;
  let authorityActive: boolean | null =
    input.authorityActive === true || input.authorityActive === false
      ? input.authorityActive
      : null;
  let authorityStatusText = 'Authority status unknown';
  let operatingAuthorityText: string | null = null;
  let citeSnapshot = false;
  let snapshotAsOfLabel: string | null = null;
  let suppressIntrastate = false;
  let otherDockets: string[] = [];
  let roleHeadline: string | null = null;
  let roleDetail: string | null = null;
  let interstateHhg: RegulatoryEvidence['interstateHhgAuthority'] = 'unknown';

  const rawCommon = raw ? stringOrNull(raw.commonAuthorityStatus) : null;
  const rawContract = raw ? stringOrNull(raw.contractAuthorityStatus) : null;
  const rawBroker = raw ? stringOrNull(raw.brokerAuthorityStatus) : null;
  const rawCarrierActive =
    isActiveAuthorityCode(rawCommon) || isActiveAuthorityCode(rawContract);
  const rawBrokerActive = isActiveAuthorityCode(rawBroker);
  const rawHasAuthorityFields = Boolean(rawCommon || rawContract || rawBroker);
  const rawOperation = operationFromRaw(raw);
  const rawAuthorityText = raw ? formatAuthorityStatus(raw) : null;
  const rawOperating = raw ? deriveOperatingAuthorityStatus(raw) : 'NONE';

  if (snapshot) {
    source = 'reviewed_safer_snapshot';
    citeSnapshot = true;
    const official = snapshot.mcNumbers.map((value) => value.replace(/^0+/, ''));
    const storedMatches =
      storedMcParts.length > 0 && storedMcParts.every((part) => official.includes(part));
    withheldStoredMc =
      storedMcParts.length > 0 && !storedMatches ? input.mcNumber?.trim() || null : null;
    mcDigits = associationWithholdsMc ? '' : official.join(', ');
    legalName = snapshot.legalName;
    dbaName = snapshot.dbaName;
    const snapRole = snapshotRole(snapshot);
    role = snapRole.role;
    roleHeadline = snapRole.headline;
    roleDetail = snapRole.detail;
    serviceScope = snapshot.operation;
    suppressIntrastate = snapshot.operation === 'interstate';
    otherDockets = [...snapshot.otherDockets];
    authorityStatusText = snapshot.authorityText;
    snapshotAsOfLabel = formatUtcDay(snapshot.asOf);
    authorityActive = input.outOfService ? false : true;
    operatingAuthorityText = rawAuthorityText;
    if (input.outOfService) {
      interstateHhg = 'inactive';
      authorityStatusText = 'Out-of-service order reported';
    } else if (snapshot.householdGoodsMotorCarrier) interstateHhg = 'current';
    else if (snapshot.householdGoodsBroker) interstateHhg = 'broker_record';
    else interstateHhg = 'unknown';
  } else if (raw) {
    source = 'fmcsa_raw';
    const rawMc = mcFromRaw(raw);
    if (associationWithholdsMc) {
      mcDigits = '';
    } else if (rawMc.length) {
      const storedMatches =
        storedMcParts.length > 0 && storedMcParts.every((part) => rawMc.includes(part));
      withheldStoredMc =
        storedMcParts.length > 0 && !storedMatches ? input.mcNumber?.trim() || null : null;
      mcDigits = rawMc.join(', ');
    } else {
      mcDigits = storedMcParts.join(', ');
    }
    legalName = extractLegalFromFmcsaRaw(raw) ?? extractLegalFromFmcsaRaw(input.fmcsaRaw) ?? legalName;
    dbaName = dbaFromRaw(raw) ?? dbaName;
    const fromAuthority = roleFromFlags(rawCarrierActive, rawBrokerActive);
    const fromCensus = formatEntityTypeLabel(extractEntityType(raw));
    role =
      fromAuthority ??
      (fromCensus === 'Carrier/Broker'
        ? 'Carrier / Broker'
        : fromCensus === 'Carrier' || fromCensus === 'Broker'
          ? fromCensus
          : roleFromStored(input.entityType, input.services));
    operatingAuthorityText = rawAuthorityText;
    // The matched record decides. With no authority code on it, a stored true flag stays
    // unknown: the record does not support it.
    const recordAuthority = fmcsaRecordAuthority(input.fmcsaRaw, input.usdotNumber).active;
    if (input.outOfService) {
      authorityActive = false;
      authorityStatusText = 'Out-of-service order reported';
    } else if (recordAuthority === true && rawOperating === 'ACTIVE') {
      authorityActive = true;
      authorityStatusText = rawAuthorityText ?? 'Active';
    } else if (recordAuthority === false || rawOperating === 'INACTIVE' || rawHasAuthorityFields) {
      authorityActive = false;
      authorityStatusText = rawAuthorityText ?? 'Inactive or revoked';
    } else if (authorityActive === false) {
      authorityStatusText = 'Inactive or revoked';
    } else {
      authorityActive = null;
    }

    const interstateSignal =
      rawOperation === 'interstate' || rawOperating === 'ACTIVE' || rawCarrierActive || rawBrokerActive;
    if (interstateSignal) {
      serviceScope = 'interstate';
      suppressIntrastate = true;
    } else if (rawOperation === 'intrastate') {
      serviceScope = 'intrastate';
    }

    if (role === 'Broker' && (rawBrokerActive || authorityActive === true)) {
      interstateHhg = 'broker_record';
    } else if (
      (role === 'Carrier' || role === 'Carrier / Broker') &&
      authorityActive === true &&
      serviceScope !== 'intrastate'
    ) {
      interstateHhg = 'current';
    } else if (authorityActive === false) {
      interstateHhg = 'not_current';
    } else if (serviceScope === 'intrastate') {
      interstateHhg = 'intrastate';
    }
  } else {
    source =
      storedMcParts.length || legalName || input.entityType || input.fmcsaLastChecked
        ? 'stored_columns'
        : 'none';
    mcDigits = associationWithholdsMc ? '' : storedMcParts.join(', ') || (input.mcNumber?.trim() ?? '');
    role = roleFromStored(input.entityType, input.services);
    if (input.outOfService) {
      authorityStatusText = 'Out-of-service order reported';
      authorityActive = false;
    } else if (authorityActive === true) {
      authorityStatusText = 'Active';
    } else if (authorityActive === false) {
      authorityStatusText = 'Inactive or revoked';
    }
    if (role === 'Broker' && authorityActive === true) interstateHhg = 'broker_record';
    else if (
      (role === 'Carrier' || role === 'Carrier / Broker') &&
      authorityActive === true &&
      serviceScope !== 'intrastate'
    ) {
      interstateHhg = 'current';
    } else if (authorityActive === false) {
      interstateHhg = 'not_current';
    } else if (authorityActive === true && serviceScope === 'intrastate') {
      interstateHhg = 'intrastate';
    }
  }

  if (raw && matchedRawIndicatesInactiveUsdot(input.fmcsaRaw, raw)) {
    authorityActive = false;
    interstateHhg = 'inactive';
    authorityStatusText = inactiveUsdotStatusText(input.fmcsaRaw, raw);
    operatingAuthorityText = authorityStatusText;
    const registrationLabel = inactiveUsdotRegistrationLabel(input.fmcsaRaw, raw);
    roleHeadline =
      registrationLabel === 'Not Authorized'
        ? 'USDOT not authorized to operate'
        : 'USDOT registration inactive';
    roleDetail =
      'Matched FMCSA census evidence shows this USDOT is inactive or not allowed to operate. This listing is not a current interstate household-goods carrier record.';
  } else if (
    !raw &&
    (input.interstateHhgAuthority === 'inactive' ||
      String(input.usdotStatus ?? '').trim().toUpperCase() === 'INACTIVE')
  ) {
    authorityActive = false;
    interstateHhg = 'inactive';
    authorityStatusText = 'USDOT registration inactive';
    operatingAuthorityText = authorityStatusText;
    roleHeadline = 'USDOT registration inactive';
    roleDetail =
      'Matched FMCSA census evidence shows this USDOT is inactive or not allowed to operate. This listing is not a current interstate household-goods carrier record.';
  }

  // SAFER household-goods audit (MOVE-GOOGLE-SEO-RECOVERY-001 item 2). A reviewed snapshot wins.
  const audit = snapshot ? null : freshSaferAudit(input);
  let auditDetail: string | null = null;
  let saferAuditCoverage: string | null = null;
  let outOfService: boolean | null =
    input.outOfService === true || input.outOfService === false ? input.outOfService : null;
  let governedUsdotStatus = (stringOrNull(input.usdotStatus)?.toUpperCase() ?? null) as Company['usdotStatus'];
  if (audit?.outOfService) {
    outOfService = true;
    governedUsdotStatus = 'OUT OF SERVICE';
  } else if (audit?.reportsActive) {
    // Dated, identity-matched SAFER evidence newer than the stored check: a stored
    // out-of-service flag or status it contradicts is superseded. Authority is not granted here.
    if (outOfService === true && authorityStatusText === 'Out-of-service order reported') {
      authorityStatusText = 'Authority status unknown';
      if (authorityActive === false) authorityActive = null;
    }
    outOfService = false;
    governedUsdotStatus = 'ACTIVE';
  }
  if (audit) {
    const checked = `SAFER household-goods check, ${audit.checkedLabel}`;
    const clearInactiveHeadline = () => {
      if (interstateHhg === 'inactive') {
        roleHeadline = null;
        roleDetail = null;
      }
    };
    if (audit.outOfService || audit.category === 'not_authorized_or_oos') {
      authorityActive = false;
      interstateHhg = 'not_current';
      authorityStatusText = audit.outOfService
        ? 'Out-of-service order reported'
        : 'No active operating authority on SAFER';
      auditDetail = `${checked}: ${audit.outOfService ? 'out-of-service order reported' : 'no active operating authority'}.`;
      saferAuditCoverage = audit.outOfService
        ? SAFER_AUDIT_COVERAGE.outOfService
        : SAFER_AUDIT_COVERAGE.notAuthorized;
    } else if (audit.category === 'authorized_hhg_mover') {
      clearInactiveHeadline();
      authorityActive = true;
      interstateHhg = 'current';
      if (role !== 'Carrier' && role !== 'Carrier / Broker') role = 'Carrier';
      serviceScope = 'interstate';
      suppressIntrastate = true;
      authorityStatusText = 'Household-goods carrier authority on SAFER';
      operatingAuthorityText = authorityStatusText;
      auditDetail = `${checked}: household-goods motor carrier authority listed. Confirm the current SAFER record before booking.`;
    } else if (audit.category === 'broker_hhg_only') {
      clearInactiveHeadline();
      authorityActive = true;
      interstateHhg = 'broker_record';
      role = 'Broker';
      authorityStatusText = 'Household-goods broker authority on SAFER';
      operatingAuthorityText = authorityStatusText;
      auditDetail = `${checked}: household-goods broker authority only. A broker arranges the move; carrier authority is not listed.`;
    } else if (audit.category === 'general_freight_only' || audit.category === 'hhg_freight_forwarder') {
      // Withdraws a household-goods claim; never grants or restores authority.
      const forwarder = audit.category === 'hhg_freight_forwarder';
      if (interstateHhg === 'current' || interstateHhg === 'unknown') interstateHhg = 'not_current';
      auditDetail = forwarder
        ? `${checked}: household-goods freight forwarder. Carrier authority is not listed.`
        : `${checked}: general freight authority only. Household-goods authority is not listed.`;
      saferAuditCoverage = forwarder ? SAFER_AUDIT_COVERAGE.forwarder : SAFER_AUDIT_COVERAGE.generalFreight;
    } else if (audit.category === 'unknown_inactive_record') {
      if (interstateHhg === 'current') interstateHhg = 'unknown';
      auditDetail = `${checked}: no active SAFER record returned. Unknown is not inactive.`;
    }
  }

  const rawSafety = safetyFromRaw(raw);
  const storedSafety = decodeSafetyRating(input.fmcsaSafetyRating);
  const safetyRating: SafetyRatingLabel =
    rawSafety && rawSafety !== 'Not Rated'
      ? rawSafety
      : storedSafety && storedSafety !== 'Not Rated'
        ? storedSafety
        : rawSafety ?? storedSafety ?? 'Not Rated';

  const filings = insuranceFromRaw(raw);
  const asOfIso = snapshot?.asOf ?? input.fmcsaLastChecked ?? null;
  const asOfLabel = snapshot
    ? formatUtcDay(snapshot.asOf)
    : formatObservedDay(input.fmcsaLastChecked);
  const insuranceClockLabel = formatObservedDay(input.fmcsaLastChecked);
  const insuranceStatus = filings.length ? 'on_file' : 'needs_confirmation';
  const insuranceLabel = filings.length ? 'On file' : 'Needs confirmation';
  const insuranceDetail = filings.length
    ? `${filings.map((filing) => `${filing.label} insurance on file: ${filing.onFile}`).join('. ')}. Stored FMCSA census filing${insuranceClockLabel ? ` as of ${insuranceClockLabel}` : '; refresh date not recorded'}. Confirm the current official record before booking.`
    : 'An insurance filing is not stored on this profile. Confirm it on the official record.';

  const powerUnits =
    positivePowerUnits(raw ? extractPowerUnits(raw) : null) ??
    positivePowerUnits(input.powerUnits);

  const refreshParts: string[] = [];
  if (snapshot) {
    refreshParts.push(`SAFER snapshot as of ${snapshotAsOfLabel}.`);
    refreshParts.push(directoryRefresh(input.fmcsaLastChecked));
    if (snapshot.registrationNote) refreshParts.push(snapshot.registrationNote);
  } else if (asOfLabel) {
    refreshParts.push(storedRefresh(input.fmcsaLastChecked));
  }

  let interstateHhgAuthorityLabel = 'Unknown';
  let interstateHhgAuthorityDetail =
    'Interstate household-goods authority is not established on this profile. Unknown is not inactive.';
  if (interstateHhg === 'current') {
    interstateHhgAuthorityLabel = 'Current record';
    interstateHhgAuthorityDetail = snapshot
      ? snapshot.authorityText
      : rawAuthorityText
        ? `Stored FMCSA operating authority: ${rawAuthorityText}. Open the official record before you treat it as household-goods authority.`
        : 'A current carrier operating-authority flag is stored. Open the official record before you treat it as household-goods authority.';
  } else if (interstateHhg === 'not_current') {
    interstateHhgAuthorityLabel = 'Confirm before booking';
    interstateHhgAuthorityDetail = 'Stored evidence does not show current operating authority.';
  } else if (interstateHhg === 'inactive') {
    interstateHhgAuthorityLabel = 'Inactive';
    interstateHhgAuthorityDetail =
      'Matched FMCSA census evidence shows this USDOT is inactive or not allowed to operate. Stale active-authority flags are not treated as current interstate authority.';
  } else if (interstateHhg === 'broker_record') {
    interstateHhgAuthorityDetail =
      'The stored authority flag is a broker record, not interstate household-goods carrier authority.';
  } else if (interstateHhg === 'intrastate') {
    interstateHhgAuthorityDetail =
      'This profile is marked in-state. Interstate household-goods authority is not established here.';
  }
  if (auditDetail) interstateHhgAuthorityDetail = auditDetail;
  if (audit) refreshParts.push(`SAFER household-goods check ${audit.checkedLabel}.`);

  const entityType = entityTypeFromRole(role) ?? formatEntityTypeLabel(input.entityType);

  return {
    usdot: usdot && usdot !== '0' ? usdot : null,
    mcDigits,
    mcFormatted: mcDigits
      ? mcDigits
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => `MC-${part}`)
          .join(' and ')
      : null,
    withheldStoredMc,
    legalName,
    dbaName,
    role,
    entityType,
    interstateHhgAuthority: interstateHhg,
    interstateHhgAuthorityLabel,
    interstateHhgAuthorityDetail,
    saferAuditCoverage,
    outOfService,
    usdotStatus: interstateHhg === 'inactive' ? 'INACTIVE' : governedUsdotStatus,
    serviceScope,
    authorityActive,
    authorityStatusText,
    operatingAuthorityText,
    safetyRating,
    insuranceStatus,
    insuranceLabel,
    insuranceDetail,
    insuranceFilings: filings,
    powerUnits,
    complaintPeriodLabel: '12-month FMCSA complaint count',
    evidenceAsOf: asOfIso,
    evidenceAsOfLabel: asOfLabel,
    refreshText: refreshParts.join(' ') || 'FMCSA data not yet refreshed',
    source,
    censusOnFile: Boolean(raw),
    citeSnapshot,
    saferUrl,
    snapshotAsOfLabel,
    suppressIntrastate,
    otherDockets,
    roleHeadline,
    roleDetail,
  };
}

const PUBLIC_INTERSTATE_HHG: ReadonlySet<RegulatoryEvidence['interstateHhgAuthority']> = new Set([
  'current',
  'not_current',
  'unknown',
  'broker_record',
  'intrastate',
  'inactive',
]);

export function resolveRegulatoryEvidenceFromCompany(
  company: RegulatoryEvidenceInput & Partial<Company>,
): RegulatoryEvidence {
  const computed = resolveRegulatoryEvidence({
    id: company.id,
    name: company.name,
    usdotNumber: company.usdotNumber,
    mcNumber: company.mcNumber,
    fmcsaLegalName: company.fmcsaLegalName,
    dbaName: company.dbaName,
    entityType: company.entityType,
    services: company.services,
    serviceScope: company.serviceScope,
    authorityActive: company.authorityActive,
    outOfService: company.outOfService,
    fmcsaLastChecked: company.fmcsaLastChecked,
    fmcsaSafetyRating: company.fmcsaSafetyRating,
    powerUnits: company.powerUnits,
    fmcsaRaw: company.fmcsaRaw ?? null,
    identifierIntegrity: company.identifierIntegrity,
    usdotStatus: company.usdotStatus,
    interstateHhgAuthority: company.interstateHhgAuthority,
    saferHhgAuditCategory: company.saferHhgAuditCategory,
    saferHhgAuditOutOfService: company.saferHhgAuditOutOfService,
    saferHhgAuditLookedUpAt: company.saferHhgAuditLookedUpAt,
    saferHhgAuditUsdotStatus: company.saferHhgAuditUsdotStatus,
  });
  const precomputed = company.interstateHhgAuthority;
  if (
    !company.fmcsaRaw &&
    precomputed &&
    PUBLIC_INTERSTATE_HHG.has(precomputed) &&
    computed.interstateHhgAuthority !== precomputed
  ) {
    return {
      ...computed,
      interstateHhgAuthority: precomputed,
      interstateHhgAuthorityLabel:
        precomputed === 'current'
          ? 'Current record'
          : precomputed === 'not_current'
            ? 'Confirm before booking'
            : precomputed === 'inactive'
              ? 'Inactive'
              : 'Unknown',
      interstateHhgAuthorityDetail:
        precomputed === 'inactive'
          ? 'Matched FMCSA census evidence shows this USDOT is inactive or not allowed to operate. Stale active-authority flags are not treated as current interstate authority.'
          : precomputed === 'not_current'
            ? 'Stored evidence does not show current operating authority.'
            : computed.interstateHhgAuthorityDetail,
    };
  }
  return computed;
}

/**
 * Overlay resolved display fields onto a Company.
 * Does not write the database. Association-review MCs stay withheld.
 */
export function applyRegulatoryEvidenceToCompany<T extends Company>(company: T): T {
  const evidence = resolveRegulatoryEvidenceFromCompany(company);
  const services = Array.isArray(company.services)
    ? (company.services.filter((item) =>
        evidence.suppressIntrastate ? !/^local\s*mover$/i.test(String(item)) : true,
      ) as T['services'])
    : company.services;

  return {
    ...company,
    mcNumber: company.identifierIntegrity ? '' : evidence.mcDigits || company.mcNumber,
    serviceScope: evidence.serviceScope ?? company.serviceScope,
    entityType: evidence.entityType ?? company.entityType,
    fmcsaLegalName: evidence.legalName ?? company.fmcsaLegalName,
    dbaName: evidence.dbaName ?? company.dbaName ?? null,
    fmcsaSafetyRating: evidence.safetyRating,
    // The resolver's answer, unknown included. A stored flag never fills it in.
    authorityActive: evidence.authorityActive,
    usdotStatus: evidence.usdotStatus ?? company.usdotStatus,
    // The governing evidence's out-of-service answer; a superseded stored flag is not kept.
    outOfService: evidence.outOfService ?? company.outOfService,
    interstateHhgAuthority: evidence.interstateHhgAuthority,
    coverage: coverageCopyForRegulatoryEvidence(company.coverage, evidence) as T['coverage'],
    powerUnits: evidence.powerUnits ?? company.powerUnits ?? null,
    services,
  };
}

const INTERSTATE_HHG_COVERAGE_PLACEHOLDER =
  /interstate household-goods authority/i;

export const BROKER_ONLY_COVERAGE_COPY =
  'Broker authority only — arranges moves; does not operate trucks directly';

/** Profile/compare coverage copy. Inactive and broker-only records must not claim interstate HHG carrier authority. */
export function coverageCopyForRegulatoryEvidence(
  coverage: string | null | undefined,
  evidence: Pick<
    RegulatoryEvidence,
    'interstateHhgAuthority' | 'authorityStatusText' | 'role'
  > &
    Partial<Pick<RegulatoryEvidence, 'saferAuditCoverage'>>,
): string {
  const raw = (coverage ?? '').trim();
  if (evidence.saferAuditCoverage) {
    // No authority or out of service: always. Freight-only and forwarder: only in place of
    // authority placeholder or national service-area copy, which they cannot support.
    const always =
      evidence.saferAuditCoverage === SAFER_AUDIT_COVERAGE.notAuthorized ||
      evidence.saferAuditCoverage === SAFER_AUDIT_COVERAGE.outOfService;
    if (
      always ||
      !raw ||
      INTERSTATE_HHG_COVERAGE_PLACEHOLDER.test(raw) ||
      /^(continental us|all 50 states|nationwide|national)$/i.test(raw)
    ) {
      return evidence.saferAuditCoverage;
    }
  }
  if (evidence.interstateHhgAuthority === 'inactive') {
    if (/not allowed to operate|not authorized/i.test(evidence.authorityStatusText)) {
      return 'USDOT not authorized to operate — confirm current operating authority with FMCSA';
    }
    return 'USDOT registration inactive — confirm current operating authority with FMCSA';
  }
  if (
    (evidence.role === 'Broker' || evidence.interstateHhgAuthority === 'broker_record') &&
    (!raw || INTERSTATE_HHG_COVERAGE_PLACEHOLDER.test(raw))
  ) {
    return BROKER_ONLY_COVERAGE_COPY;
  }
  return raw;
}

/** Shared MC label for tables, emails, and copy summaries. */
export function mcLabelForDisplay(input: RegulatoryEvidenceInput): string {
  const evidence = resolveRegulatoryEvidence(input);
  return evidence.mcFormatted ?? '';
}
