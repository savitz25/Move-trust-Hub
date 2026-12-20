/**
 * Customer-research revocation for Unified Move Candidate 7.
 * Federated sessions (mth_federated or session_generation) are allowed only
 * while the Move link is active, the generation matches, and the JWT iat is
 * not older than revoked_before_at. Native Move sessions carry neither claim.
 * A 600-second access-token bound is recorded for later Auth settings. It is
 * not enforced here. R-AUTH jwt_exp stays unmeasured and is not changed.
 * This module does not read a hosted database.
 */
export const MOVE_ACCESS_JWT_MAX_SECONDS = 600;
export const REVOCATION_ENFORCEMENT = "move-link-session-generation";

const FEDERATED_METADATA_KEYS = ["mth_federated", "session_generation", "mth_provision_ask_sub"] as const;

export type BoundDecision =
  | { ok: true }
  | { ok: false; reason: "jwt_bound" | "generation_mismatch" | "generation_missing" | "revoked" };

export type ResearchDenyReason =
  | "LINK_MISSING"
  | "LINK_REVOKED"
  | "SESSION_GENERATION_MISMATCH"
  | "SESSION_REVOKED_BEFORE_IAT";

export type ResearchDecision =
  | { ok: true; reason: "ALLOW" }
  | { ok: false; reason: ResearchDenyReason };

export type ConsumerLinkState = {
  method: "verified_ownership" | "new_specialist_account";
  revoked: boolean;
  sessionGeneration: number;
  /** Epoch seconds. Null until a revocation write sets it. */
  revokedBeforeAt: number | null;
};

/** A failed link read. Federated sessions fail closed. Native sessions do not. */
export type LinkRead = ConsumerLinkState | null | "unreadable";

export function recordSessionGeneration(metadata: Record<string, unknown>, generation: number): Record<string, unknown> {
  if (!Number.isInteger(generation) || generation < 0) {
    throw new Error("generation_rejected");
  }
  return { ...metadata, session_generation: generation };
}

/**
 * Token-lifetime bound retained for the specialist fixture. The decision
 * matrix below does not call this. Auth jwt_exp is not changed from here.
 */
export function researchMutationAllowed(input: {
  jwtExpiresInSeconds: number | null;
  claimGeneration: number | null;
  linkGeneration: number | null;
  linkPresent: boolean;
  linkRevoked: boolean;
}): BoundDecision {
  if (input.linkRevoked) return { ok: false, reason: "revoked" };
  if (input.jwtExpiresInSeconds != null && input.jwtExpiresInSeconds > MOVE_ACCESS_JWT_MAX_SECONDS) {
    return { ok: false, reason: "jwt_bound" };
  }
  if (!input.linkPresent && input.claimGeneration == null) return { ok: true };
  if (!input.linkPresent || input.claimGeneration == null || input.linkGeneration == null) {
    return { ok: false, reason: "generation_missing" };
  }
  if (input.claimGeneration !== input.linkGeneration) return { ok: false, reason: "generation_mismatch" };
  return { ok: true };
}

export function stripFederatedAppMetadata(metadata: Record<string, unknown>): Record<string, unknown> {
  const next = { ...metadata };
  for (const key of FEDERATED_METADATA_KEYS) delete next[key];
  return next;
}

/** Unlink updates the link row only. It does not delete saved research. */
export function planVerifiedOwnershipUnlink(link: { sessionGeneration: number }, nowIso: string) {
  if (!Number.isInteger(link.sessionGeneration) || link.sessionGeneration < 0) {
    throw new Error("generation_rejected");
  }
  return {
    revokedAt: nowIso,
    revokedBeforeAt: nowIso,
    sessionGeneration: link.sessionGeneration + 1,
    deletesSavedResearch: false as const,
  };
}

type SessionClaims = {
  federated: boolean;
  generation: number | null;
};

function sessionClaims(appMetadata: unknown): SessionClaims {
  const record = appMetadata && typeof appMetadata === "object" ? appMetadata as Record<string, unknown> : {};
  const raw = record.session_generation;
  const generation = typeof raw === "number" && Number.isInteger(raw) && raw >= 0
    ? raw
    : typeof raw === "string" && /^[0-9]+$/.test(raw)
      ? Number(raw)
      : null;
  const federated = record.mth_federated === true || (raw !== undefined && raw !== null);
  return { federated, generation: federated ? generation : null };
}

function allow(): ResearchDecision {
  return { ok: true, reason: "ALLOW" };
}

function deny(reason: ResearchDenyReason): ResearchDecision {
  return { ok: false, reason };
}

/**
 * Finding 1 matrix.
 * Native means no mth_federated claim and no session_generation claim.
 * An active native new_specialist_account is allowed. The determination
 * table has no deny row for that case. A revoked new_specialist_account
 * shell is denied. verified_ownership stays allowed after unlink.
 */
export function customerResearchDecisionFromLink(
  appMetadata: unknown,
  link: LinkRead,
  iat: number | null = null,
): ResearchDecision {
  const claims = sessionClaims(appMetadata);
  if (!claims.federated) {
    if (link === "unreadable" || link == null) return allow();
    if (link.method === "verified_ownership") return allow();
    if (link.method === "new_specialist_account") return link.revoked ? deny("LINK_REVOKED") : allow();
    return deny("LINK_MISSING");
  }
  if (link === "unreadable" || link == null) return deny("LINK_MISSING");
  if (link.revoked) return deny("LINK_REVOKED");
  if (claims.generation == null || claims.generation !== link.sessionGeneration) {
    return deny("SESSION_GENERATION_MISMATCH");
  }
  if (link.revokedBeforeAt != null && (iat == null || iat < link.revokedBeforeAt)) {
    return deny("SESSION_REVOKED_BEFORE_IAT");
  }
  return allow();
}

/** No link row supplied. Native sessions are allowed. Federated sessions are not. */
export function customerResearchDecision(appMetadata: unknown): ResearchDecision {
  return customerResearchDecisionFromLink(appMetadata, null, null);
}
