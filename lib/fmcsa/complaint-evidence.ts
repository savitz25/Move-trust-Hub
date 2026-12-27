/**
 * Provenance for an FMCSA complaints-API count.
 * Stored on fmcsa_raw under FMCSA_COMPLAINT_EVIDENCE_KEY so other census
 * fields stay put. PR #292 stores SAFER household-goods audit data on the
 * same object under `_safer_hhg_audit`. A merge has to keep both keys.
 * This is not a household-goods authority fact.
 */
export const FMCSA_COMPLAINT_EVIDENCE_KEY = '_fmcsaComplaintEvidence';

export const FMCSA_COMPLAINT_SOURCE = 'fmcsa_complaints_api' as const;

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

function evidenceOnSnapshot(snapshot: {
  complaintEvidence?: FmcsaComplaintEvidence | null;
  raw?: unknown;
}): FmcsaComplaintEvidence | null {
  return snapshot.complaintEvidence ?? readFmcsaComplaintEvidence(snapshot.raw);
}

/**
 * Stored census plus the new carrier snapshot. Keys that exist only on the
 * stored row, including `_safer_hhg_audit`, stay. The complaints-API record
 * on the snapshot replaces any older evidence.
 */
export function fmcsaRawWithComplaintEvidence(
  storedRaw: unknown,
  snapshot: { complaintEvidence?: FmcsaComplaintEvidence | null; raw?: unknown }
): Record<string, unknown> {
  const evidence = evidenceOnSnapshot(snapshot);
  const merged = { ...asRawRecord(storedRaw), ...asRawRecord(snapshot.raw) };
  if (evidence) merged[FMCSA_COMPLAINT_EVIDENCE_KEY] = evidence;
  return merged;
}

/**
 * Write complaint evidence when the stored row has none, the status changes,
 * or a verified count changes. The same verified count, including zero, and
 * the same unavailable status do not need another write. Retrieval time is
 * the snapshot's time.
 */
export function complaintEvidencePersistPatch(
  storedRaw: unknown,
  snapshot: { complaintEvidence?: FmcsaComplaintEvidence | null; raw?: unknown }
): Record<string, unknown> | null {
  const incoming = evidenceOnSnapshot(snapshot);
  if (!incoming) return null;
  const stored = readFmcsaComplaintEvidence(storedRaw);
  if (stored && stored.status === incoming.status) {
    if (stored.status === 'unavailable') return null;
    if (stored.status === 'verified' && stored.count === incoming.count) return null;
  }
  const patch: Record<string, unknown> = {
    fmcsa_raw: fmcsaRawWithComplaintEvidence(storedRaw, snapshot),
  };
  if (incoming.status === 'verified') {
    patch.fmcsa_complaints = incoming.count;
    patch.complaints_last_12m = incoming.count;
  }
  return patch;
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
