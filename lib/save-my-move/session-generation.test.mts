import assert from "node:assert/strict";
import test from "node:test";

import {
  MOVE_ACCESS_JWT_MAX_SECONDS,
  customerResearchDecision,
  customerResearchDecisionFromLink,
  planVerifiedOwnershipUnlink,
  recordSessionGeneration,
  researchMutationAllowed,
  stripFederatedAppMetadata,
  type ConsumerLinkState,
} from "./session-generation.ts";

const activeVerified: ConsumerLinkState = {
  method: "verified_ownership",
  revoked: false,
  sessionGeneration: 2,
  revokedBeforeAt: 1_700,
};

test("a short token bound is recorded and is not the revocation mechanism", () => {
  assert.equal(MOVE_ACCESS_JWT_MAX_SECONDS, 600);
  const minted = recordSessionGeneration({ provider: "email" }, 2);
  assert.equal(minted.session_generation, 2);
  assert.equal(minted.provider, "email");
  assert.deepEqual(
    researchMutationAllowed({
      jwtExpiresInSeconds: 60,
      claimGeneration: 2,
      linkGeneration: 2,
      linkPresent: true,
      linkRevoked: true,
    }),
    { ok: false, reason: "revoked" },
  );
});

test("native Move sign-in is allowed with no link and after verified unlink", () => {
  assert.deepEqual(customerResearchDecision({}), { ok: true, reason: "ALLOW" });
  assert.deepEqual(customerResearchDecision(null), { ok: true, reason: "ALLOW" });
  assert.deepEqual(customerResearchDecision({ provider: "email" }), { ok: true, reason: "ALLOW" });
  assert.deepEqual(
    customerResearchDecisionFromLink({ provider: "email" }, null),
    { ok: true, reason: "ALLOW" },
  );
  assert.deepEqual(
    customerResearchDecisionFromLink({ provider: "email" }, { ...activeVerified, revoked: true }),
    { ok: true, reason: "ALLOW" },
  );
  assert.deepEqual(
    customerResearchDecisionFromLink({ provider: "email" }, activeVerified),
    { ok: true, reason: "ALLOW" },
  );
  assert.deepEqual(
    customerResearchDecisionFromLink({ provider: "email" }, "unreadable"),
    { ok: true, reason: "ALLOW" },
  );
});

test("a federated claim without a matching active link is denied", () => {
  assert.deepEqual(
    customerResearchDecision({ mth_federated: true, session_generation: 2 }),
    { ok: false, reason: "LINK_MISSING" },
  );
  assert.deepEqual(
    customerResearchDecisionFromLink({ mth_federated: true, session_generation: 2 }, null),
    { ok: false, reason: "LINK_MISSING" },
  );
  assert.deepEqual(
    customerResearchDecisionFromLink({ mth_federated: true, session_generation: 2 }, "unreadable"),
    { ok: false, reason: "LINK_MISSING" },
  );
  assert.deepEqual(
    customerResearchDecisionFromLink({ mth_federated: true, session_generation: 2 }, { ...activeVerified, revoked: true }, 1_800),
    { ok: false, reason: "LINK_REVOKED" },
  );
  assert.deepEqual(
    customerResearchDecisionFromLink({ mth_federated: true, session_generation: 1 }, activeVerified, 1_800),
    { ok: false, reason: "SESSION_GENERATION_MISMATCH" },
  );
  assert.deepEqual(
    customerResearchDecisionFromLink({ mth_federated: true, session_generation: 2 }, activeVerified, 1_699),
    { ok: false, reason: "SESSION_REVOKED_BEFORE_IAT" },
  );
  assert.deepEqual(
    customerResearchDecisionFromLink({ mth_federated: true, session_generation: 2 }, activeVerified, 1_700),
    { ok: true, reason: "ALLOW" },
  );
});

test("an unlinked provisioned shell is denied and an active one is allowed", () => {
  const shell: ConsumerLinkState = {
    method: "new_specialist_account",
    revoked: true,
    sessionGeneration: 1,
    revokedBeforeAt: 1_800,
  };
  assert.deepEqual(customerResearchDecisionFromLink({ provider: "email" }, shell), { ok: false, reason: "LINK_REVOKED" });
  assert.deepEqual(
    customerResearchDecisionFromLink({ provider: "email" }, { ...shell, revoked: false }),
    { ok: true, reason: "ALLOW" },
  );
});

test("unlink strips federated metadata, keeps the tombstone, and does not delete saved research", () => {
  const planned = planVerifiedOwnershipUnlink({ sessionGeneration: 4 }, "2026-12-20T00:00:00.000Z");
  assert.equal(planned.revokedAt, "2026-12-20T00:00:00.000Z");
  assert.equal(planned.sessionGeneration, 5);
  assert.equal(planned.deletesSavedResearch, false);
  const stripped = stripFederatedAppMetadata({
    provider: "email",
    providers: ["email"],
    mth_federated: true,
    session_generation: 4,
    mth_provision_ask_sub: "ask-subject",
  });
  assert.deepEqual(stripped, { provider: "email", providers: ["email"] });
});
