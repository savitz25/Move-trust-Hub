import type { ParsedCarrierNumber } from '@/lib/verify-dot/schema';
import {
  classifyDotLookupResponse,
  type DotLookupResult,
} from '@/lib/fmcsa/refresh/inactive-dot';
import { isFetchAbortError } from '@/lib/fmcsa/refresh/budget';
import {
  mergeComplaintEvidence,
  unavailableComplaintEvidence,
  verifiedComplaintEvidence,
  type FmcsaComplaintEvidence,
} from '@/lib/fmcsa/complaint-evidence';
import type { FmcsaCarrierSnapshot } from '@/lib/fmcsa/refresh/types';
import { FMCSA_REFRESH_CONFIG, sleep } from '@/lib/fmcsa/refresh/rate-limit';

export type { DotLookupResult } from '@/lib/fmcsa/refresh/inactive-dot';

export const FMCSA_SUPPLEMENTAL_LIST_KEYS = [
  'cargoCarried',
  'operationClassification',
  'authority',
  'oos',
] as const;

export type FmcsaSupplementalListKey = (typeof FMCSA_SUPPLEMENTAL_LIST_KEYS)[number];

/** One QCMobile supplemental list. A failed request is marked and has no array. */
export type FmcsaSupplemental = {
  cargoCarried?: unknown[];
  operationClassification?: unknown[];
  authority?: unknown[];
  oos?: unknown[];
  failedRequests?: Partial<Record<FmcsaSupplementalListKey, true>>;
};

type FmcsaApiCarrier = {
  dotNumber?: number | string;
  docketNumber?: string;
  legalName?: string;
  dbaName?: string;
  phyStreet?: string;
  phyCity?: string;
  phyState?: string;
  phyZipcode?: string;
  telephone?: string;
  allowedToOperate?: string;
  safetyRating?: string;
  oosDate?: string;
  commonAuthorityStatus?: string;
  contractAuthorityStatus?: string;
  brokerAuthorityStatus?: string;
  commonAuthorityRevocation?: string;
  contractAuthorityRevocation?: string;
  brokerAuthorityRevocation?: string;
  totalComplaints?: number;
  complaintCount?: number;
  totalInspections?: number;
  totalPowerUnits?: number;
  totalDrivers?: number;
  mcs150Mileage?: number | string;
  mcs150mileage?: number | string;
  annualMileage?: number | string;
  censusTypeId?: { censusType?: string; censusTypeDesc?: string };
  carrierOperation?: { carrierOperationDesc?: string; carrierOperationCode?: string };
  _supplemental?: FmcsaSupplemental;
};

export function formatFmcsaPhysicalAddress(carrier: FmcsaApiCarrier): string | null {
  const address = [carrier.phyStreet, carrier.phyCity, carrier.phyState, carrier.phyZipcode]
    .filter(Boolean)
    .join(', ');
  return address || null;
}

function normalizeSafetyRating(
  raw?: string | null
): FmcsaCarrierSnapshot['safetyRating'] {
  const value = (raw ?? '').trim();
  if (value === 'Satisfactory' || value === 'Conditional' || value === 'Unsatisfactory') {
    return value;
  }
  return 'Not Rated';
}

function isAuthorityActive(status?: string | null): boolean {
  if (!status) return false;
  const code = status.trim().toUpperCase();
  return code === 'A' || code === 'ACTIVE';
}

function parseRevocationDate(carrier: FmcsaApiCarrier): string | null {
  const candidates = [
    carrier.commonAuthorityRevocation,
    carrier.contractAuthorityRevocation,
    carrier.brokerAuthorityRevocation,
  ].filter(Boolean) as string[];

  if (!candidates.length) return null;
  const parsed = candidates
    .map((d) => new Date(d))
    .filter((d) => !Number.isNaN(d.getTime()))
    .sort((a, b) => b.getTime() - a.getTime())[0];
  return parsed ? parsed.toISOString().slice(0, 10) : null;
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch (error) {
    if (isFetchAbortError(error)) throw error;
    return null;
  }
}

export async function lookupCarrierByDot(
  dot: string,
  webKey: string,
  signal?: AbortSignal
): Promise<DotLookupResult & { carrier: FmcsaApiCarrier | null }> {
  const base = 'https://mobile.fmcsa.dot.gov/qc/services/carriers';
  const url = `${base}/${encodeURIComponent(dot)}?webKey=${encodeURIComponent(webKey)}`;
  const json = await fetchJson<Record<string, unknown>>(url, signal);
  const classified = classifyDotLookupResponse(dot, json);
  return {
    ...classified,
    carrier: (classified.carrier as FmcsaApiCarrier | null) ?? null,
  };
}

export async function fetchCarrierByDot(
  dot: string,
  webKey: string,
  signal?: AbortSignal
): Promise<FmcsaApiCarrier | null> {
  const result = await lookupCarrierByDot(dot, webKey, signal);
  return result.carrier;
}

async function fetchCarrierByMc(
  mc: string,
  webKey: string,
  signal?: AbortSignal
): Promise<FmcsaApiCarrier | null> {
  const base = 'https://mobile.fmcsa.dot.gov/qc/services/carriers';
  const digits = mc.replace(/\D/g, '');
  const url = `${base}/docket-number/MC${encodeURIComponent(digits)}?webKey=${encodeURIComponent(webKey)}`;
  const json = await fetchJson<{ content?: { carrier?: FmcsaApiCarrier } }>(url, signal);
  return json?.content?.carrier ?? null;
}

function extractContentArray(json: Record<string, unknown>, keys: readonly string[]): unknown[] {
  const content = json.content;
  if (!content || typeof content !== 'object') return [];
  const record = content as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') return [value];
  }
  return [];
}

const SUPPLEMENTAL_CONTENT_KEYS: Record<FmcsaSupplementalListKey, readonly string[]> = {
  cargoCarried: ['cargoCarried', 'cargoClasses', 'cargoClass'],
  operationClassification: [
    'operationClassifications',
    'operationClassification',
    'operationClasses',
    'operationClass',
  ],
  authority: ['carrierAuthority', 'authority', 'authorities'],
  oos: ['oos', 'oosList', 'outOfService'],
};

function supplementalRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/**
 * `null` is a failed request. A JSON object is a successful response, and
 * missing or empty content is an empty list. Those two results stay distinct.
 */
export function supplementalFromEndpointPayloads(
  payloads: Record<FmcsaSupplementalListKey, Record<string, unknown> | null>
): FmcsaSupplemental {
  const supplemental: FmcsaSupplemental = {};
  const failedRequests: Partial<Record<FmcsaSupplementalListKey, true>> = {};
  for (const key of FMCSA_SUPPLEMENTAL_LIST_KEYS) {
    const json = payloads[key];
    if (json == null) {
      failedRequests[key] = true;
      continue;
    }
    supplemental[key] = extractContentArray(json, SUPPLEMENTAL_CONTENT_KEYS[key]);
  }
  if (Object.keys(failedRequests).length > 0) supplemental.failedRequests = failedRequests;
  return supplemental;
}

/**
 * A failed list keeps its previous rows only for the same USDOT.
 * A successful list, including an empty one, replaces that key.
 * A failed list for a different USDOT is omitted and still marked failed.
 */
export function retainFetchedSupplemental(
  storedSupplemental: unknown,
  fetchedSupplemental: unknown,
  sameUsdot: boolean
): FmcsaSupplemental {
  const stored = supplementalRecord(storedSupplemental) ?? {};
  const fetched = supplementalRecord(fetchedSupplemental) ?? {};
  const failed = supplementalRecord(fetched.failedRequests) ?? {};
  const next: FmcsaSupplemental = {};
  const failedRequests: Partial<Record<FmcsaSupplementalListKey, true>> = {};
  for (const key of FMCSA_SUPPLEMENTAL_LIST_KEYS) {
    const requestFailed = failed[key] === true && !Array.isArray(fetched[key]);
    if (requestFailed) {
      failedRequests[key] = true;
      if (sameUsdot && Array.isArray(stored[key])) next[key] = stored[key] as unknown[];
      continue;
    }
    if (Array.isArray(fetched[key])) next[key] = fetched[key] as unknown[];
  }
  if (Object.keys(failedRequests).length > 0) next.failedRequests = failedRequests;
  return next;
}

async function fetchSupplementalCarrierData(
  dot: string,
  webKey: string,
  signal?: AbortSignal
): Promise<FmcsaSupplemental> {
  const base = 'https://mobile.fmcsa.dot.gov/qc/services/carriers';
  const key = `webKey=${encodeURIComponent(webKey)}`;

  const [cargoJson, opJson, authorityJson, oosJson] = await Promise.all([
    fetchJson<Record<string, unknown>>(`${base}/${encodeURIComponent(dot)}/cargo-carried?${key}`, signal),
    fetchJson<Record<string, unknown>>(
      `${base}/${encodeURIComponent(dot)}/operation-classification?${key}`,
      signal
    ),
    fetchJson<Record<string, unknown>>(`${base}/${encodeURIComponent(dot)}/authority?${key}`, signal),
    fetchJson<Record<string, unknown>>(`${base}/${encodeURIComponent(dot)}/oos?${key}`, signal),
  ]);

  return supplementalFromEndpointPayloads({
    cargoCarried: cargoJson,
    operationClassification: opJson,
    authority: authorityJson,
    oos: oosJson,
  });
}

type ComplaintsApiPayload = {
  content?: { complaints?: Array<{ complaintCount?: unknown; total?: unknown } | null> };
  complaintCount?: unknown;
};

function nonNegativeCount(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return value;
}

function complaintRowCount(row: { complaintCount?: unknown; total?: unknown } | null): number | null {
  if (!row || typeof row !== 'object') return null;
  if (row.complaintCount != null && row.complaintCount !== '') return nonNegativeCount(row.complaintCount);
  if (row.total != null && row.total !== '') return nonNegativeCount(row.total);
  return null;
}

/**
 * Explicit zero is a count. A missing or invalid count on any array entry
 * makes the whole lookup unavailable. A top-level count is used as-is.
 */
export function complaintCountFromApiPayload(json: ComplaintsApiPayload | null | undefined): number | null {
  if (!json || typeof json !== 'object') return null;
  if (json.complaintCount != null && json.complaintCount !== '') {
    return nonNegativeCount(json.complaintCount);
  }
  const complaints = json.content?.complaints;
  if (!Array.isArray(complaints) || complaints.length === 0) return null;
  let sum = 0;
  for (const row of complaints) {
    const count = complaintRowCount(row);
    if (count == null) return null;
    sum += count;
  }
  return sum;
}

async function fetchComplaintsByDot(
  dot: string,
  webKey: string,
  signal?: AbortSignal
): Promise<number | null> {
  const base = 'https://mobile.fmcsa.dot.gov/qc/services/carriers';
  const url = `${base}/${encodeURIComponent(dot)}/complaints?webKey=${encodeURIComponent(webKey)}`;
  const json = await fetchJson<ComplaintsApiPayload>(url, signal);
  return complaintCountFromApiPayload(json);
}

function snapshotFromCarrier(
  carrier: FmcsaApiCarrier,
  dot: string,
  mcNumber: string | undefined,
  complaints: number | null,
  complaintEvidence: FmcsaComplaintEvidence
): FmcsaCarrierSnapshot {
  const allowed = (carrier.allowedToOperate ?? '').trim().toUpperCase() === 'Y';
  const authorityActive =
    allowed &&
    (isAuthorityActive(carrier.commonAuthorityStatus) ||
      isAuthorityActive(carrier.contractAuthorityStatus) ||
      isAuthorityActive(carrier.brokerAuthorityStatus));

  const shipments = Math.max(
    Number(carrier.totalPowerUnits ?? 0) * 50,
    Number(carrier.totalInspections ?? 0) * 10,
    1000
  );

  return {
    dotNumber: String(carrier.dotNumber ?? dot),
    mcNumber,
    legalName: carrier.legalName,
    dbaName: carrier.dbaName,
    allowedToOperate: allowed,
    authorityActive,
    outOfService: Boolean(carrier.oosDate),
    safetyRating: normalizeSafetyRating(carrier.safetyRating),
    complaintsLast12m: complaints,
    complaintEvidence,
    shipments,
    revocationDate: parseRevocationDate(carrier),
    commonAuthorityStatus: carrier.commonAuthorityStatus,
    brokerAuthorityStatus: carrier.brokerAuthorityStatus,
    raw: mergeComplaintEvidence(carrier as Record<string, unknown>, complaintEvidence),
  };
}

export async function snapshotFromResolvedCarrier(params: {
  carrier: FmcsaApiCarrier;
  dot: string;
  mcNumber?: string;
  webKey: string;
  signal?: AbortSignal;
}): Promise<FmcsaCarrierSnapshot | null> {
  const retrievedAt = new Date().toISOString();
  const complaintFetch = await fetchComplaintsByDot(params.dot, params.webKey, params.signal);
  // A missing or failed complaints-API lookup is not a zero. Census complaint
  // fields are not copied in as a fallback.
  const complaintEvidence =
    complaintFetch !== null && Number.isFinite(complaintFetch) && complaintFetch >= 0
      ? verifiedComplaintEvidence(complaintFetch, retrievedAt)
      : unavailableComplaintEvidence(retrievedAt);
  const complaints = complaintEvidence.status === 'verified' ? complaintEvidence.count : null;

  const supplemental = await fetchSupplementalCarrierData(params.dot, params.webKey, params.signal);
  await sleep(FMCSA_REFRESH_CONFIG.requestDelayMs);

  const enrichedCarrier: FmcsaApiCarrier = {
    ...params.carrier,
    _supplemental: supplemental,
  };

  return snapshotFromCarrier(
    enrichedCarrier,
    params.dot,
    params.mcNumber,
    complaints,
    complaintEvidence
  );
}

/** Fetch FMCSA snapshot by parsed USDOT or MC docket (primary lookup for suggest/verify flows). */
export async function fetchFmcsaCarrierByParsed(
  parsed: ParsedCarrierNumber,
  signal?: AbortSignal
): Promise<FmcsaCarrierSnapshot | null> {
  const webKey = process.env.FMCSA_WEB_KEY?.trim();
  if (!webKey) return null;

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= FMCSA_REFRESH_CONFIG.maxRetries; attempt++) {
    if (attempt > 0) {
      await sleep(FMCSA_REFRESH_CONFIG.retryBackoffMs * attempt);
    }

    try {
      if (parsed.type === 'MC') {
        const carrier = await fetchCarrierByMc(parsed.value, webKey, signal);
        if (!carrier?.legalName) {
          lastError = new Error(`No carrier data for MC ${parsed.value}`);
          continue;
        }
        const dot = String(carrier.dotNumber ?? '').replace(/\D/g, '');
        if (!dot) {
          lastError = new Error(`MC ${parsed.value} missing linked USDOT`);
          continue;
        }
        return snapshotFromResolvedCarrier({
          carrier,
          dot,
          mcNumber: parsed.value,
          webKey,
          signal,
        });
      }

      const dot = parsed.value.replace(/\D/g, '');
      const lookup = await lookupCarrierByDot(dot, webKey, signal);
      const carrier = lookup.carrier;
      if (!carrier?.legalName) {
        lastError = new Error(
          lookup.saferMessage ?? `No carrier data for DOT ${dot}`
        );
        continue;
      }

      const mcDigits = carrier.docketNumber?.replace(/\D/g, '') || undefined;
      return snapshotFromResolvedCarrier({
        carrier,
        dot,
        mcNumber: mcDigits,
        webKey,
        signal,
      });
    } catch (err) {
      if (isFetchAbortError(err)) throw err;
      lastError = err;
    }
  }

  console.error('[fmcsa-refresh] fetch by parsed failed', {
    type: parsed.type,
    value: parsed.value,
    error: lastError,
  });
  return null;
}

/** Fetch FMCSA carrier snapshot by USDOT with retries and rate limiting. */
export async function fetchFmcsaCarrierSnapshot(
  usdot: string,
  mcNumber?: string | null,
  signal?: AbortSignal
): Promise<FmcsaCarrierSnapshot | null> {
  const dot = usdot.replace(/\D/g, '');
  if (!dot) return null;

  const parsed = {
    type: 'DOT' as const,
    value: dot,
    display: `DOT ${dot}`,
  };

  const snapshot = await fetchFmcsaCarrierByParsed(parsed, signal);
  if (!snapshot) return null;

  if (mcNumber?.replace(/\D/g, '')) {
    return {
      ...snapshot,
      mcNumber: mcNumber.replace(/\D/g, ''),
    };
  }

  return snapshot;
}