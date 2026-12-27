import { retainFetchedSupplemental } from '@/lib/fmcsa/refresh/fetch-carrier-core';

/**
 * Provenance for an FMCSA complaints-API count.
 * Stored on fmcsa_raw under FMCSA_COMPLAINT_EVIDENCE_KEY.
 * A full carrier lookup replaces census fields. TrustHub metadata for the
 * same USDOT is kept separately. This is not a household-goods authority fact.
 */
export const FMCSA_COMPLAINT_EVIDENCE_KEY = '_fmcsaComplaintEvidence';

/** A failed complaints lookup recorded beside a retained verified count. */
export const FMCSA_COMPLAINT_CHECK_FAILURE_KEY = '_fmcsaComplaintCheckFailure';

/** SAFER household-goods audit written beside the carrier record. Not census data. */
export const FMCSA_SAFER_HHG_AUDIT_KEY = '_safer_hhg_audit';

/** Name-search notes attached by fetch-company.ts. Not census data. */
export const FMCSA_LOOKUP_META_KEY = '_lookupMeta';

const TRUSTHUB_METADATA_KEYS = [
  FMCSA_SAFER_HHG_AUDIT_KEY,
  FMCSA_LOOKUP_META_KEY,
  FMCSA_COMPLAINT_EVIDENCE_KEY,
  FMCSA_COMPLAINT_CHECK_FAILURE_KEY,
] as const;

export const FMCSA_COMPLAINT_SOURCE = 'fmcsa_complaints_api' as const;

export type FmcsaComplaintCheckFailure = {
  source: typeof FMCSA_COMPLAINT_SOURCE;
  retrievedAt: string;
};

/**
 * Minimal complaints fact for a directory or shortlist payload.
 * This is not the census blob.
 */
export type DirectoryComplaintEvidence = {
  count: number | null;
  source: typeof FMCSA_COMPLAINT_SOURCE;
  retrievedAt: string;
  failedCheck: boolean;
};

export type FmcsaComplaintEvidence =
  | {
      status: 'verified';
      count: number;
      source: typeof FMCSA_COMPLAINT_SOURCE;
      retrievedAt: string;
    }
  | {
      status: 'unavailable';
      source: typeof FMCSA_COMPLAINT_SOURCE;
      retrievedAt: string;
    };

export function verifiedComplaintEvidence(
  count: number,
  retrievedAt: string
): FmcsaComplaintEvidence {
  return {
    status: 'verified',
    count,
    source: FMCSA_COMPLAINT_SOURCE,
    retrievedAt,
  };
}

export function unavailableComplaintEvidence(retrievedAt: string): FmcsaComplaintEvidence {
  return {
    status: 'unavailable',
    source: FMCSA_COMPLAINT_SOURCE,
    retrievedAt,
  };
}

function isVerified(value: unknown): value is Extract<FmcsaComplaintEvidence, { status: 'verified' }> {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return (
    row.status === 'verified' &&
    row.source === FMCSA_COMPLAINT_SOURCE &&
    typeof row.retrievedAt === 'string' &&
    row.retrievedAt.trim().length > 0 &&
    typeof row.count === 'number' &&
    Number.isFinite(row.count) &&
    row.count >= 0
  );
}

function isUnavailable(value: unknown): value is Extract<FmcsaComplaintEvidence, { status: 'unavailable' }> {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return (
    row.status === 'unavailable' &&
    row.source === FMCSA_COMPLAINT_SOURCE &&
    typeof row.retrievedAt === 'string' &&
    row.retrievedAt.trim().length > 0
  );
}

/** A complaints-API result with source and retrieval time. Census keys alone are not this. */
export function readFmcsaComplaintEvidence(raw: unknown): FmcsaComplaintEvidence | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = (raw as Record<string, unknown>)[FMCSA_COMPLAINT_EVIDENCE_KEY];
  if (isVerified(value)) return value;
  if (isUnavailable(value)) return value;
  return null;
}

/** Copy the census object and attach the complaints-API result. Other keys stay. */
export function mergeComplaintEvidence(
  raw: Record<string, unknown> | null | undefined,
  evidence: FmcsaComplaintEvidence
): Record<string, unknown> {
  return { ...(raw ?? {}), [FMCSA_COMPLAINT_EVIDENCE_KEY]: evidence };
}

function asRawRecord(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return { ...(raw as Record<string, unknown>) };
}

function isCheckFailure(value: unknown): value is FmcsaComplaintCheckFailure {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return (
    row.source === FMCSA_COMPLAINT_SOURCE &&
    typeof row.retrievedAt === 'string' &&
    row.retrievedAt.trim().length > 0
  );
}

export function readFmcsaComplaintCheckFailure(raw: unknown): FmcsaComplaintCheckFailure | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = (raw as Record<string, unknown>)[FMCSA_COMPLAINT_CHECK_FAILURE_KEY];
  return isCheckFailure(value) ? value : null;
}

function verifiedOnRaw(raw: unknown): Extract<FmcsaComplaintEvidence, { status: 'verified' }> | null {
  const evidence = readFmcsaComplaintEvidence(raw);
  return evidence?.status === 'verified' ? evidence : null;
}

function evidenceOnSnapshot(snapshot: {
  complaintEvidence?: FmcsaComplaintEvidence | null;
  raw?: unknown;
}): FmcsaComplaintEvidence | null {
  return snapshot.complaintEvidence ?? readFmcsaComplaintEvidence(snapshot.raw);
}

function isNewerVerified(
  incoming: Extract<FmcsaComplaintEvidence, { status: 'verified' }>,
  stored: Extract<FmcsaComplaintEvidence, { status: 'verified' }> | null
): boolean {
  if (!stored) return true;
  const incomingTime = Date.parse(incoming.retrievedAt);
  const storedTime = Date.parse(stored.retrievedAt);
  if (!Number.isFinite(incomingTime) || !Number.isFinite(storedTime)) return true;
  return incomingTime >= storedTime;
}

/** Digits only, with leading zeros removed, so "USDOT 0614506" matches "614506". */
export function normalizeFmcsaUsdot(value: unknown): string | null {
  if (value == null) return null;
  const digits = String(value).replace(/\D/g, '').replace(/^0+/, '');
  return digits || null;
}

function stringOrNull(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

/** USDOT on a stored or incoming FMCSA object, using the same fields as the profile hide check. */
export function usdotOnFmcsaRaw(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const carrier = raw as Record<string, unknown>;
  const nested =
    carrier.carrier && typeof carrier.carrier === 'object'
      ? (carrier.carrier as Record<string, unknown>)
      : null;
  const content =
    carrier.content && typeof carrier.content === 'object'
      ? (carrier.content as Record<string, unknown>)
      : null;
  const contentCarrier =
    content?.carrier && typeof content.carrier === 'object'
      ? (content.carrier as Record<string, unknown>)
      : null;
  return normalizeFmcsaUsdot(
    stringOrNull(carrier.dotNumber) ??
      stringOrNull(carrier.dot_number) ??
      stringOrNull(carrier.usdot) ??
      stringOrNull(nested?.dotNumber) ??
      stringOrNull(nested?.dot_number) ??
      stringOrNull(contentCarrier?.dotNumber) ??
      stringOrNull(contentCarrier?.dot_number) ??
      stringOrNull(content?.dotNumber) ??
      stringOrNull(content?.dot_number)
  );
}

/**
 * Company USDOT before this write, and the USDOT the company row will store.
 * Compare both with the USDOT inside the stored raw and the incoming raw.
 */
export type FmcsaCarrierIdentity = {
  currentUsdot?: string | null;
  resultingUsdot?: string | null;
};

export type FmcsaRawWritePlan = {
  /** Carrier object to store. Null when there is nothing safe to write. */
  raw: Record<string, unknown> | null;
  /**
   * False when the incoming record's USDOT conflicts with the resulting
   * company USDOT. Callers must leave the stored fmcsa_raw column unchanged.
   */
  writeRaw: boolean;
  /** Stored carrier fields, cargo, complaints, and audit were not copied. */
  droppedStoredCarrier: boolean;
  /** When true, write `complaintCount` into both complaint columns. Null clears them. */
  setComplaintColumns: boolean;
  complaintCount: number | null;
};

/**
 * A full QCMobile carrier record has a USDOT, a legal name, and an operating-status
 * field (`allowedToOperate`, `allowToOperate`, or `statusCode`).
 * `commonAuthorityStatus` and `oosDate` are not required: a full record may omit
 * them, and a successful full lookup must not keep the stored values.
 * A publishing fragment such as `{ legalName, totalPowerUnits, complaintCount }`
 * has no operating-status field and is partial. A partial record overlays the
 * keys it contains and does not erase stored carrier fields it omits.
 * `_supplemental` is FMCSA carrier data (cargo, authority, out of service), not
 * TrustHub metadata. The same USDOT keeps a stored `_supplemental` when the
 * incoming record omits it. New supplemental data replaces it. A failed cargo,
 * operation classification, authority, or out-of-service request keeps that
 * list's previous rows for the same USDOT and is marked on `failedRequests`.
 * A successful list, including an empty one, replaces the previous list.
 * A different USDOT does not keep the stored lists. Successful lists from the
 * new carrier are saved, and a failed list is marked and left empty.
 * Omitted census fields such as `commonAuthorityStatus` and `oosDate` are
 * still removed.
 * Separate TrustHub metadata, preserved only for the same USDOT, is
 * `_safer_hhg_audit`, `_lookupMeta`, `_fmcsaComplaintEvidence`, and
 * `_fmcsaComplaintCheckFailure`. Complaint keys follow the evidence rules
 * below rather than a blind copy.
 */
export function isFullFmcsaCarrierRecord(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const row = raw as Record<string, unknown>;
  const legal = String(row.legalName ?? row.legal_name ?? '').trim();
  const hasOperatingStatus =
    row.allowedToOperate != null || row.allowToOperate != null || row.statusCode != null;
  return Boolean(usdotOnFmcsaRaw(row) && legal && hasOperatingStatus);
}

function carrierFields(raw: Record<string, unknown>): Record<string, unknown> {
  const next = { ...raw };
  for (const key of TRUSTHUB_METADATA_KEYS) delete next[key];
  return next;
}

function sameCarrierMetadata(raw: Record<string, unknown>): Record<string, unknown> {
  const meta: Record<string, unknown> = {};
  if (Object.hasOwn(raw, FMCSA_SAFER_HHG_AUDIT_KEY)) {
    meta[FMCSA_SAFER_HHG_AUDIT_KEY] = raw[FMCSA_SAFER_HHG_AUDIT_KEY];
  }
  if (Object.hasOwn(raw, FMCSA_LOOKUP_META_KEY)) {
    meta[FMCSA_LOOKUP_META_KEY] = raw[FMCSA_LOOKUP_META_KEY];
  }
  return meta;
}

function resolveResultingUsdot(
  storedRaw: unknown,
  incomingRaw: unknown,
  identity?: FmcsaCarrierIdentity
): string | null {
  return (
    normalizeFmcsaUsdot(identity?.resultingUsdot) ??
    usdotOnFmcsaRaw(incomingRaw) ??
    normalizeFmcsaUsdot(identity?.currentUsdot) ??
    usdotOnFmcsaRaw(storedRaw)
  );
}

function applyComplaintRetention(
  merged: Record<string, unknown>,
  storedRaw: unknown,
  incomingEvidence: FmcsaComplaintEvidence | null,
  keepStoredComplaint: boolean
): void {
  delete merged[FMCSA_COMPLAINT_EVIDENCE_KEY];
  delete merged[FMCSA_COMPLAINT_CHECK_FAILURE_KEY];
  const storedEvidence = keepStoredComplaint ? readFmcsaComplaintEvidence(storedRaw) : null;
  const storedVerified = storedEvidence?.status === 'verified' ? storedEvidence : null;
  const storedFailure = storedVerified ? readFmcsaComplaintCheckFailure(storedRaw) : null;

  if (!incomingEvidence) {
    if (storedEvidence) merged[FMCSA_COMPLAINT_EVIDENCE_KEY] = storedEvidence;
    if (storedFailure) merged[FMCSA_COMPLAINT_CHECK_FAILURE_KEY] = storedFailure;
    else if (!keepStoredComplaint) {
      merged[FMCSA_COMPLAINT_EVIDENCE_KEY] = unavailableComplaintEvidence(new Date().toISOString());
    }
    return;
  }

  if (incomingEvidence.status === 'verified') {
    if (isNewerVerified(incomingEvidence, storedVerified)) {
      merged[FMCSA_COMPLAINT_EVIDENCE_KEY] = incomingEvidence;
      return;
    }
    if (storedVerified) merged[FMCSA_COMPLAINT_EVIDENCE_KEY] = storedVerified;
    if (storedFailure) merged[FMCSA_COMPLAINT_CHECK_FAILURE_KEY] = storedFailure;
    return;
  }

  if (storedVerified) {
    merged[FMCSA_COMPLAINT_EVIDENCE_KEY] = storedVerified;
    merged[FMCSA_COMPLAINT_CHECK_FAILURE_KEY] = {
      source: FMCSA_COMPLAINT_SOURCE,
      retrievedAt: incomingEvidence.retrievedAt,
    };
    return;
  }

  merged[FMCSA_COMPLAINT_EVIDENCE_KEY] = incomingEvidence;
}

/**
 * When `keepStoredComplaint` is false the previous carrier is a different USDOT.
 * Missing complaint evidence is stored as unavailable so the old count cannot remain.
 * The `new Date()` fallback runs only in that identity-change branch when the
 * incoming record has no retrieval time of its own.
 */
function finishComplaintPlan(
  merged: Record<string, unknown>,
  droppedStoredCarrier: boolean
): Pick<FmcsaRawWritePlan, 'setComplaintColumns' | 'complaintCount'> {
  const verified = verifiedOnRaw(merged);
  const failure = readFmcsaComplaintCheckFailure(merged);
  if (verified && !failure) {
    return { setComplaintColumns: true, complaintCount: verified.count };
  }
  if (droppedStoredCarrier) {
    return { setComplaintColumns: true, complaintCount: null };
  }
  return { setComplaintColumns: false, complaintCount: null };
}

function plainObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/**
 * Same-USDOT keeps an omitted `_supplemental`. A fetched `_supplemental`
 * replaces each successful list and keeps a failed list only for that USDOT.
 */
function applySupplementalRetention(
  merged: Record<string, unknown>,
  stored: Record<string, unknown>,
  incoming: Record<string, unknown>,
  sameUsdot: boolean
): void {
  if (!Object.hasOwn(incoming, '_supplemental')) {
    const storedSupplemental = plainObject(stored._supplemental);
    if (sameUsdot && storedSupplemental) merged._supplemental = storedSupplemental;
    else delete merged._supplemental;
    return;
  }
  merged._supplemental = retainFetchedSupplemental(
    stored._supplemental,
    incoming._supplemental,
    sameUsdot
  );
}

/**
 * Replace carrier fields on a full record for the same USDOT, overlay a partial
 * record, and refuse an incoming record whose USDOT is a different carrier.
 * Same-USDOT `_supplemental` stays when the incoming record omits it.
 */
export function planFmcsaRawWrite(
  storedRaw: unknown,
  incomingRaw: unknown,
  incomingEvidence: FmcsaComplaintEvidence | null,
  identity?: FmcsaCarrierIdentity
): FmcsaRawWritePlan {
  const stored = asRawRecord(storedRaw);
  const incoming = asRawRecord(incomingRaw);
  const resulting = resolveResultingUsdot(stored, incoming, identity);
  const incomingDot = usdotOnFmcsaRaw(incoming);
  const storedDot = usdotOnFmcsaRaw(stored);
  const current = normalizeFmcsaUsdot(identity?.currentUsdot);
  const incomingConflicts = Boolean(incomingDot && resulting && incomingDot !== resulting);
  const droppedStoredCarrier = Boolean(
    (storedDot && resulting && storedDot !== resulting) ||
      (current && resulting && current !== resulting)
  );

  if (incomingConflicts) {
    return {
      raw: Object.keys(stored).length ? stored : null,
      writeRaw: false,
      droppedStoredCarrier,
      setComplaintColumns: false,
      complaintCount: null,
    };
  }

  const full = isFullFmcsaCarrierRecord(incoming);
  const base = droppedStoredCarrier
    ? carrierFields(incoming)
    : full
      ? carrierFields(incoming)
      : { ...carrierFields(stored), ...carrierFields(incoming) };
  const metadata = droppedStoredCarrier
    ? sameCarrierMetadata(incoming)
    : { ...sameCarrierMetadata(stored), ...sameCarrierMetadata(incoming) };
  const merged = { ...base, ...metadata };
  applySupplementalRetention(merged, stored, incoming, !droppedStoredCarrier);
  const evidence = incomingEvidence ?? (droppedStoredCarrier ? null : readFmcsaComplaintEvidence(incoming));
  applyComplaintRetention(merged, stored, evidence, !droppedStoredCarrier);
  return {
    raw: merged,
    writeRaw: true,
    droppedStoredCarrier,
    ...finishComplaintPlan(merged, droppedStoredCarrier),
  };
}

/**
 * Census merge for one carrier.
 * A full record replaces carrier fields. A partial record overlays.
 * Same-USDOT metadata (`_safer_hhg_audit`, `_lookupMeta`) is kept.
 * A newer verified complaints lookup replaces the retained count and clears
 * a failed attempt. A failed lookup keeps the previous verified count and
 * its original retrieval time, and records the failure separately. With no
 * previous verified count, the failure is stored as unavailable.
 * Callers that persist the result must use `planFmcsaRawWrite` and skip the
 * write when `writeRaw` is false.
 */
export function mergeFmcsaRawWithLookup(
  storedRaw: unknown,
  incomingRaw: unknown,
  incomingEvidence: FmcsaComplaintEvidence | null,
  identity?: FmcsaCarrierIdentity
): Record<string, unknown> {
  const plan = planFmcsaRawWrite(storedRaw, incomingRaw, incomingEvidence, identity);
  if (!plan.writeRaw) return asRawRecord(storedRaw);
  return plan.raw ?? {};
}

/**
 * A failed carrier lookup with no new census.
 * Keeps the stored record. A verified count, including zero, stays with its
 * original retrieval time and the failed check is stored separately. With no
 * verified count, the evidence is unavailable and the count is not zero.
 * A stored record for a different USDOT is left unchanged so it stays hidden.
 */
export function recordCarrierLookupFailure(
  storedRaw: unknown,
  retrievedAt: string,
  identity?: FmcsaCarrierIdentity
): { raw: Record<string, unknown>; writeRaw: boolean } {
  const stored = asRawRecord(storedRaw);
  const current = normalizeFmcsaUsdot(identity?.currentUsdot);
  const resulting = normalizeFmcsaUsdot(identity?.resultingUsdot) ?? current;
  const storedDot = usdotOnFmcsaRaw(stored);
  const mismatched = Boolean(
    (storedDot && resulting && storedDot !== resulting) ||
      (storedDot && current && storedDot !== current)
  );
  if (mismatched) return { raw: stored, writeRaw: false };

  const next = { ...stored };
  delete next[FMCSA_COMPLAINT_EVIDENCE_KEY];
  delete next[FMCSA_COMPLAINT_CHECK_FAILURE_KEY];
  const storedEvidence = readFmcsaComplaintEvidence(stored);
  if (storedEvidence?.status === 'verified') {
    next[FMCSA_COMPLAINT_EVIDENCE_KEY] = storedEvidence;
    next[FMCSA_COMPLAINT_CHECK_FAILURE_KEY] = {
      source: FMCSA_COMPLAINT_SOURCE,
      retrievedAt,
    };
    return { raw: next, writeRaw: true };
  }
  next[FMCSA_COMPLAINT_EVIDENCE_KEY] = unavailableComplaintEvidence(retrievedAt);
  return { raw: next, writeRaw: true };
}

/** Keep a same-carrier stored record when the incoming value is null. A conflicting incoming record is not written. */
export function mergeStoredFmcsaRaw(
  storedRaw: unknown,
  incomingRaw: unknown,
  identity?: FmcsaCarrierIdentity
): Record<string, unknown> | null {
  if (incomingRaw == null) {
    const stored = asRawRecord(storedRaw);
    return Object.keys(stored).length ? stored : null;
  }
  const plan = planFmcsaRawWrite(
    storedRaw,
    incomingRaw,
    readFmcsaComplaintEvidence(incomingRaw),
    identity
  );
  if (!plan.writeRaw) {
    const stored = asRawRecord(storedRaw);
    return Object.keys(stored).length ? stored : null;
  }
  return plan.raw;
}

export function planSnapshotRaw(
  storedRaw: unknown,
  snapshot: {
    complaintEvidence?: FmcsaComplaintEvidence | null;
    raw?: unknown;
    dotNumber?: string | null;
  },
  identity?: FmcsaCarrierIdentity
): FmcsaRawWritePlan {
  const snapshotDot = normalizeFmcsaUsdot(snapshot.dotNumber) ?? usdotOnFmcsaRaw(snapshot.raw);
  return planFmcsaRawWrite(storedRaw, snapshot.raw, evidenceOnSnapshot(snapshot), {
    currentUsdot: identity?.currentUsdot,
    resultingUsdot: normalizeFmcsaUsdot(identity?.resultingUsdot) ?? snapshotDot ?? identity?.currentUsdot,
  });
}

/**
 * Stored census plus the new carrier snapshot.
 * A full snapshot replaces carrier fields and keeps same-USDOT metadata.
 */
export function fmcsaRawWithComplaintEvidence(
  storedRaw: unknown,
  snapshot: {
    complaintEvidence?: FmcsaComplaintEvidence | null;
    raw?: unknown;
    dotNumber?: string | null;
  },
  identity?: FmcsaCarrierIdentity
): Record<string, unknown> {
  const plan = planSnapshotRaw(storedRaw, snapshot, identity);
  if (!plan.writeRaw) return asRawRecord(storedRaw);
  return plan.raw ?? {};
}

function complaintState(raw: unknown): string {
  return JSON.stringify({
    evidence: readFmcsaComplaintEvidence(raw),
    failure: readFmcsaComplaintCheckFailure(raw),
  });
}

/**
 * Save complaint evidence even when the carrier hash is unchanged.
 * Every successful lookup stores its retrieval time. A failed lookup keeps
 * a previous verified count and records the failure beside it.
 */
export function complaintEvidencePersistPatch(
  storedRaw: unknown,
  snapshot: {
    complaintEvidence?: FmcsaComplaintEvidence | null;
    raw?: unknown;
    dotNumber?: string | null;
  },
  identity?: FmcsaCarrierIdentity
): Record<string, unknown> | null {
  const incoming = evidenceOnSnapshot(snapshot);
  const plan = planSnapshotRaw(storedRaw, snapshot, identity);
  if (!plan.writeRaw) return null;
  if (!incoming && !plan.droppedStoredCarrier) return null;
  if (
    !plan.droppedStoredCarrier &&
    complaintState(storedRaw) === complaintState(plan.raw)
  ) {
    return null;
  }
  const patch: Record<string, unknown> = { fmcsa_raw: plan.raw };
  if (plan.setComplaintColumns) {
    patch.fmcsa_complaints = plan.complaintCount;
    patch.complaints_last_12m = plan.complaintCount;
  }
  return patch;
}

/** Count, source, retrieval time, and whether the latest check failed. */
export function directoryComplaintEvidence(raw: unknown): DirectoryComplaintEvidence | null {
  const evidence = readFmcsaComplaintEvidence(raw);
  if (!evidence) return null;
  if (evidence.status === 'unavailable') {
    return {
      count: null,
      source: evidence.source,
      retrievedAt: evidence.retrievedAt,
      failedCheck: true,
    };
  }
  return {
    count: evidence.count,
    source: evidence.source,
    retrievedAt: evidence.retrievedAt,
    failedCheck: readFmcsaComplaintCheckFailure(raw) != null,
  };
}

/** Count to write on the complaint columns. Null unless the API lookup was verified. */
export function verifiedComplaintCount(snapshot: {
  complaintEvidence?: FmcsaComplaintEvidence | null;
  raw?: unknown;
}): number | null {
  const evidence = snapshot.complaintEvidence ?? readFmcsaComplaintEvidence(snapshot.raw);
  return evidence?.status === 'verified' ? evidence.count : null;
}

/** Add complaint columns only for a verified API count, including a verified zero. */
export function withVerifiedComplaintColumns<T extends Record<string, unknown>>(
  payload: T,
  snapshot: { complaintEvidence?: FmcsaComplaintEvidence | null; raw?: unknown }
): T {
  const count = verifiedComplaintCount(snapshot);
  if (count == null) return payload;
  return { ...payload, fmcsa_complaints: count, complaints_last_12m: count };
}
