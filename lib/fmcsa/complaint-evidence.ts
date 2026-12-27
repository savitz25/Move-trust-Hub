/**
 * Provenance for an FMCSA complaints-API count.
 * Stored on fmcsa_raw under FMCSA_COMPLAINT_EVIDENCE_KEY so other census
 * fields stay put. PR #292 stores SAFER household-goods audit data on the
 * same object under `_safer_hhg_audit`. A merge has to keep both keys.
 * This is not a household-goods authority fact.
 */
export const FMCSA_COMPLAINT_EVIDENCE_KEY = '_fmcsaComplaintEvidence';

/** A failed complaints lookup recorded beside a retained verified count. */
export const FMCSA_COMPLAINT_CHECK_FAILURE_KEY = '_fmcsaComplaintCheckFailure';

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

/**
 * Census merge. Stored-only keys such as `_safer_hhg_audit` stay.
 * A newer verified complaints lookup replaces the retained count and clears
 * a failed attempt. A failed lookup keeps the previous verified count and
 * its original retrieval time, and records the failure separately. With no
 * previous verified count, the failure is stored as unavailable.
 */
export function mergeFmcsaRawWithLookup(
  storedRaw: unknown,
  incomingRaw: unknown,
  incomingEvidence: FmcsaComplaintEvidence | null
): Record<string, unknown> {
  const stored = asRawRecord(storedRaw);
  const merged = { ...stored, ...asRawRecord(incomingRaw) };
  delete merged[FMCSA_COMPLAINT_EVIDENCE_KEY];
  delete merged[FMCSA_COMPLAINT_CHECK_FAILURE_KEY];

  const storedEvidence = readFmcsaComplaintEvidence(stored);
  const storedVerified = storedEvidence?.status === 'verified' ? storedEvidence : null;
  const storedFailure = storedVerified ? readFmcsaComplaintCheckFailure(stored) : null;

  if (!incomingEvidence) {
    if (storedEvidence) merged[FMCSA_COMPLAINT_EVIDENCE_KEY] = storedEvidence;
    if (storedFailure) merged[FMCSA_COMPLAINT_CHECK_FAILURE_KEY] = storedFailure;
    return merged;
  }

  if (incomingEvidence.status === 'verified') {
    if (isNewerVerified(incomingEvidence, storedVerified)) {
      merged[FMCSA_COMPLAINT_EVIDENCE_KEY] = incomingEvidence;
      return merged;
    }
    if (storedVerified) merged[FMCSA_COMPLAINT_EVIDENCE_KEY] = storedVerified;
    if (storedFailure) merged[FMCSA_COMPLAINT_CHECK_FAILURE_KEY] = storedFailure;
    return merged;
  }

  if (storedVerified) {
    merged[FMCSA_COMPLAINT_EVIDENCE_KEY] = storedVerified;
    merged[FMCSA_COMPLAINT_CHECK_FAILURE_KEY] = {
      source: FMCSA_COMPLAINT_SOURCE,
      retrievedAt: incomingEvidence.retrievedAt,
    };
    return merged;
  }

  merged[FMCSA_COMPLAINT_EVIDENCE_KEY] = incomingEvidence;
  return merged;
}

/** Keep stored complaint evidence and other census keys when a writer replaces fmcsa_raw. */
export function mergeStoredFmcsaRaw(
  storedRaw: unknown,
  incomingRaw: unknown
): Record<string, unknown> | null {
  if (incomingRaw == null) {
    const stored = asRawRecord(storedRaw);
    return Object.keys(stored).length ? stored : null;
  }
  return mergeFmcsaRawWithLookup(storedRaw, incomingRaw, readFmcsaComplaintEvidence(incomingRaw));
}

/**
 * Stored census plus the new carrier snapshot. Keys that exist only on the
 * stored row, including `_safer_hhg_audit`, stay.
 */
export function fmcsaRawWithComplaintEvidence(
  storedRaw: unknown,
  snapshot: { complaintEvidence?: FmcsaComplaintEvidence | null; raw?: unknown }
): Record<string, unknown> {
  return mergeFmcsaRawWithLookup(storedRaw, snapshot.raw, evidenceOnSnapshot(snapshot));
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
  snapshot: { complaintEvidence?: FmcsaComplaintEvidence | null; raw?: unknown }
): Record<string, unknown> | null {
  const incoming = evidenceOnSnapshot(snapshot);
  if (!incoming) return null;
  const nextRaw = fmcsaRawWithComplaintEvidence(storedRaw, snapshot);
  if (complaintState(storedRaw) === complaintState(nextRaw)) return null;
  const patch: Record<string, unknown> = { fmcsa_raw: nextRaw };
  const verified = verifiedOnRaw(nextRaw);
  const failure = readFmcsaComplaintCheckFailure(nextRaw);
  if (verified && !failure) {
    patch.fmcsa_complaints = verified.count;
    patch.complaints_last_12m = verified.count;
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
