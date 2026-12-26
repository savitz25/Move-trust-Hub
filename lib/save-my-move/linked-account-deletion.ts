/**
 * Linked consumer deletion for Pre-Linking Gate 3.
 * consumer_identity_links.move_user_id stays ON DELETE RESTRICT. Nothing here
 * changes that foreign key to ON DELETE CASCADE.
 * A linked delete writes an audit tombstone with no foreign key to auth.users,
 * copies assertion jtis onto that tombstone, then deletes assertions, then the
 * link row, then saved rows, then the auth user. The tombstone is what makes a
 * revoked jti or ask_sub refuse replay after the auth user is gone.
 */
export const IDENTITY_TOMBSTONE_RPC = "mth_tombstone_linked_identity";

export const SAVED_DELETE_TARGETS = [
  ["saved_inventories", "user_id"],
  ["saved_movers", "user_id"],
  ["saved_comparisons", "user_id"],
  ["saved_move_plans", "user_id"],
  ["user_profiles", "id"],
] as const;

export type IdentityMethod = "verified_ownership" | "new_specialist_account";

export type LinkedIdentity = {
  askSub: string;
  moveUserId: string;
  method: IdentityMethod;
  sessionGeneration: number;
  revokedAt: string | null;
  linkedAt: string;
};

export type AccountDeletionTombstone = {
  askSub: string;
  formerMoveUserId: string;
  method: IdentityMethod;
  sessionGeneration: number;
  linkedAt: string;
  revokedAt: string;
  deletedAt: string;
  reason: "account_deleted";
  assertionJtis: readonly string[];
};

export type DeletionStep =
  | { op: "insert_tombstone"; tombstone: AccountDeletionTombstone }
  | { op: "insert_tombstone_assertions"; askSub: string; jtis: readonly string[] }
  | { op: "delete_assertions"; askSub: string }
  | { op: "delete_link"; moveUserId: string }
  | { op: "delete_saved"; moveUserId: string }
  | { op: "delete_auth_user"; moveUserId: string };

export type QueryError = { code?: string; message?: string } | null;

export type EqResult = { data: unknown; error: QueryError };

export type EqBuilder = PromiseLike<EqResult> & {
  maybeSingle: () => Promise<EqResult>;
};

export type LinkedDeletionAdmin = {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => EqBuilder;
    };
    insert: (row: Record<string, unknown> | readonly Record<string, unknown>[]) => Promise<{ error: QueryError }>;
    delete: () => {
      eq: (column: string, value: string) => Promise<{ error: QueryError }>;
    };
  };
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: QueryError }>;
  auth: {
    admin: {
      deleteUser: (id: string) => Promise<{ error: { message?: string } | null }>;
    };
  };
};

export type RestrictingIdentityState = {
  /** Postgres fk delete action. 'r' is RESTRICT. Any other action is refused. */
  fkDeleteAction: "r" | "c" | "a" | "n";
  links: LinkedIdentity[];
  assertions: { jti: string; askSub: string }[];
  tombstones: AccountDeletionTombstone[];
  tombstoneAssertions: { jti: string; askSub: string }[];
  savedUserIds: string[];
  authUserIds: string[];
};

const ASK_SUB = /^[^\s@]{1,200}$/;

export function isMissingDbRelation(
  error: { code?: string; message?: string } | null | undefined,
  relation: string,
): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  const namesRelation = message.toLowerCase().includes(relation.toLowerCase());
  if (!namesRelation) return false;
  return error.code === "42P01"
    || error.code === "PGRST205"
    || /does not exist|schema cache/i.test(message);
}

export function isMissingTombstoneRpc(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  if (error.code === "PGRST202" || error.code === "42883") return true;
  return /mth_tombstone_linked_identity/i.test(message)
    && /does not exist|schema cache|could not find the function/i.test(message);
}

export function planLinkedAccountDeletion(input: {
  moveUserId: string;
  nowIso: string;
  link: LinkedIdentity | null;
  assertionJtis: readonly string[];
}): DeletionStep[] {
  if (!input.moveUserId || !input.nowIso) throw new Error("identity_link_delete_failed");
  const steps: DeletionStep[] = [];
  if (input.link) {
    if (input.link.moveUserId !== input.moveUserId) throw new Error("identity_link_delete_failed");
    const tombstone = tombstoneForLink(input.link, input.assertionJtis, input.nowIso);
    steps.push({ op: "insert_tombstone", tombstone });
    if (tombstone.assertionJtis.length > 0) {
      steps.push({
        op: "insert_tombstone_assertions",
        askSub: tombstone.askSub,
        jtis: tombstone.assertionJtis,
      });
    }
    steps.push({ op: "delete_assertions", askSub: tombstone.askSub });
    steps.push({ op: "delete_link", moveUserId: input.moveUserId });
  }
  steps.push({ op: "delete_saved", moveUserId: input.moveUserId });
  steps.push({ op: "delete_auth_user", moveUserId: input.moveUserId });
  return steps;
}

export function tombstoneForLink(
  link: LinkedIdentity,
  assertionJtis: readonly string[],
  nowIso: string,
): AccountDeletionTombstone {
  if (!ASK_SUB.test(link.askSub) || !/^[0-9a-f-]{36}$/i.test(link.moveUserId)) {
    throw new Error("identity_link_delete_failed");
  }
  if (link.method !== "verified_ownership" && link.method !== "new_specialist_account") {
    throw new Error("identity_link_delete_failed");
  }
  if (!Number.isInteger(link.sessionGeneration) || link.sessionGeneration < 0) {
    throw new Error("identity_link_delete_failed");
  }
  if (!link.linkedAt || !nowIso) throw new Error("identity_link_delete_failed");
  const jtis = [...new Set(assertionJtis)];
  for (const jti of jtis) {
    if (!ASK_SUB.test(jti)) throw new Error("identity_link_delete_failed");
  }
  return {
    askSub: link.askSub,
    formerMoveUserId: link.moveUserId,
    method: link.method,
    sessionGeneration: link.sessionGeneration,
    linkedAt: link.linkedAt,
    revokedAt: link.revokedAt ?? nowIso,
    deletedAt: nowIso,
    reason: "account_deleted",
    assertionJtis: jtis,
  };
}

/**
 * In-memory contract store. delete of auth.users raises fk_restrict while a
 * link row still references that user, and the whole plan rolls back.
 * fkDeleteAction other than RESTRICT ('r') is refused before any write.
 */
export function applyDeletionPlan(state: RestrictingIdentityState, steps: readonly DeletionStep[]): void {
  if (state.fkDeleteAction !== "r") throw new Error("identity_fk_restrict_required");
  const snapshot = structuredClone(state);
  try {
    for (const step of steps) applyStepToState(state, step);
  } catch (error) {
    state.fkDeleteAction = snapshot.fkDeleteAction;
    state.links = snapshot.links;
    state.assertions = snapshot.assertions;
    state.tombstones = snapshot.tombstones;
    state.tombstoneAssertions = snapshot.tombstoneAssertions;
    state.savedUserIds = snapshot.savedUserIds;
    state.authUserIds = snapshot.authUserIds;
    throw error;
  }
}

export function assertionReplayDecision(
  state: Pick<RestrictingIdentityState, "assertions" | "tombstones" | "tombstoneAssertions">,
  input: { jti: string; askSub: string },
): "new" | "replay" {
  if (state.tombstones.some((row) => row.askSub === input.askSub)) return "replay";
  if (state.tombstoneAssertions.some((row) => row.jti === input.jti)) return "replay";
  if (state.assertions.some((row) => row.jti === input.jti)) return "replay";
  return "new";
}

export function relinkDecision(
  state: Pick<RestrictingIdentityState, "links" | "tombstones">,
  askSub: string,
): "allowed" | "LINK_REVOKED" {
  if (state.tombstones.some((row) => row.askSub === askSub)) return "LINK_REVOKED";
  if (state.links.some((row) => row.askSub === askSub && row.revokedAt != null)) return "LINK_REVOKED";
  return "allowed";
}

export function tombstoneConsumeDecision(input: {
  subjectError: QueryError;
  subjectRow: unknown;
  jtiError: QueryError;
  jtiRow: unknown;
}): "replay" | "clear" | "absent" | "error" {
  if (input.subjectError) {
    if (isMissingDbRelation(input.subjectError, "consumer_identity_tombstones")) return "absent";
    return "error";
  }
  if (input.subjectRow) return "replay";
  if (input.jtiError) {
    if (isMissingDbRelation(input.jtiError, "consumer_identity_tombstone_assertions")) return "clear";
    return "error";
  }
  if (input.jtiRow) return "replay";
  return "clear";
}

export async function deleteLinkedConsumerAccount(
  admin: LinkedDeletionAdmin,
  userId: string,
  nowIso: string,
): Promise<{ deleted: true; tombstoned: boolean }> {
  const prepared = await prepareLinkedIdentity(admin, userId, nowIso);
  const steps = planLinkedAccountDeletion({
    moveUserId: userId,
    nowIso,
    link: prepared.link,
    assertionJtis: prepared.assertionJtis,
  });
  for (const step of steps) {
    if (prepared.handledByRpc && (step.op === "insert_tombstone" || step.op === "insert_tombstone_assertions" || step.op === "delete_assertions" || step.op === "delete_link")) {
      continue;
    }
    await applyStepToAdmin(admin, step);
  }
  return { deleted: true, tombstoned: prepared.tombstoned };
}

async function prepareLinkedIdentity(
  admin: LinkedDeletionAdmin,
  userId: string,
  nowIso: string,
): Promise<{ link: LinkedIdentity | null; assertionJtis: string[]; tombstoned: boolean; handledByRpc: boolean }> {
  const rpc = await admin.rpc(IDENTITY_TOMBSTONE_RPC, {
    p_move_user_id: userId,
    p_now: nowIso,
  });
  if (!rpc.error) {
    const tombstoned = typeof rpc.data === "string" && rpc.data.length > 0;
    return { link: null, assertionJtis: [], tombstoned, handledByRpc: true };
  }
  if ((rpc.error.message ?? "").includes("identity_fk_restrict_required")) {
    throw new Error("identity_fk_restrict_required");
  }
  if (!isMissingTombstoneRpc(rpc.error)) throw new Error("identity_link_delete_failed");

  const read = await admin.from("consumer_identity_links")
    .select("ask_sub, move_user_id, method, session_generation, revoked_at, linked_at")
    .eq("move_user_id", userId)
    .maybeSingle();
  if (read.error) {
    if (isMissingDbRelation(read.error, "consumer_identity_links")) {
      return { link: null, assertionJtis: [], tombstoned: false, handledByRpc: false };
    }
    throw new Error("identity_link_delete_failed");
  }
  if (!read.data || typeof read.data !== "object") {
    return { link: null, assertionJtis: [], tombstoned: false, handledByRpc: false };
  }
  const link = parseLinkRow(read.data as Record<string, unknown>, userId);
  const assertionJtis = await readAssertionJtis(admin, link.askSub);
  return { link, assertionJtis, tombstoned: true, handledByRpc: false };
}

async function readAssertionJtis(admin: LinkedDeletionAdmin, askSub: string): Promise<string[]> {
  const listed = await admin.from("consumed_assertions").select("jti").eq("ask_sub", askSub);
  if (listed.error) {
    if (isMissingDbRelation(listed.error, "consumed_assertions")) return [];
    throw new Error("identity_link_delete_failed");
  }
  if (!Array.isArray(listed.data)) throw new Error("identity_link_delete_failed");
  const jtis: string[] = [];
  for (const row of listed.data) {
    if (!row || typeof row !== "object" || typeof (row as { jti?: unknown }).jti !== "string") {
      throw new Error("identity_link_delete_failed");
    }
    jtis.push((row as { jti: string }).jti);
  }
  return jtis;
}

async function applyStepToAdmin(admin: LinkedDeletionAdmin, step: DeletionStep): Promise<void> {
  if (step.op === "insert_tombstone") {
    const inserted = await admin.from("consumer_identity_tombstones").insert({
      ask_sub: step.tombstone.askSub,
      former_move_user_id: step.tombstone.formerMoveUserId,
      method: step.tombstone.method,
      session_generation: step.tombstone.sessionGeneration,
      linked_at: step.tombstone.linkedAt,
      revoked_at: step.tombstone.revokedAt,
      deleted_at: step.tombstone.deletedAt,
      reason: step.tombstone.reason,
      assertion_jtis: [...step.tombstone.assertionJtis],
    });
    if (inserted.error) {
      if (isMissingDbRelation(inserted.error, "consumer_identity_tombstones")) {
        throw new Error("identity_tombstone_required");
      }
      if (inserted.error.code !== "23505") throw new Error("identity_link_delete_failed");
      const existing = await admin.from("consumer_identity_tombstones")
        .select("former_move_user_id")
        .eq("ask_sub", step.tombstone.askSub)
        .maybeSingle();
      const former = existing.data && typeof existing.data === "object"
        ? (existing.data as { former_move_user_id?: unknown }).former_move_user_id
        : null;
      if (existing.error || former !== step.tombstone.formerMoveUserId) {
        throw new Error("identity_link_delete_failed");
      }
    }
    return;
  }
  if (step.op === "insert_tombstone_assertions") {
    const inserted = await admin.from("consumer_identity_tombstone_assertions").insert(
      step.jtis.map((jti) => ({ jti, ask_sub: step.askSub })),
    );
    if (inserted.error) {
      if (isMissingDbRelation(inserted.error, "consumer_identity_tombstone_assertions")) {
        throw new Error("identity_tombstone_required");
      }
      if (inserted.error.code !== "23505") throw new Error("identity_link_delete_failed");
      for (const jti of step.jtis) {
        const existing = await admin.from("consumer_identity_tombstone_assertions")
          .select("ask_sub")
          .eq("jti", jti)
          .maybeSingle();
        const askSub = existing.data && typeof existing.data === "object"
          ? (existing.data as { ask_sub?: unknown }).ask_sub
          : null;
        if (existing.error || askSub !== step.askSub) throw new Error("identity_link_delete_failed");
      }
    }
    return;
  }
  if (step.op === "delete_assertions") {
    const removed = await admin.from("consumed_assertions").delete().eq("ask_sub", step.askSub);
    if (removed.error && !isMissingDbRelation(removed.error, "consumed_assertions")) {
      throw new Error("identity_link_delete_failed");
    }
    return;
  }
  if (step.op === "delete_link") {
    const removed = await admin.from("consumer_identity_links").delete().eq("move_user_id", step.moveUserId);
    if (removed.error) throw new Error("identity_link_delete_failed");
    return;
  }
  if (step.op === "delete_saved") {
    for (const [table, column] of SAVED_DELETE_TARGETS) {
      const removed = await admin.from(table).delete().eq(column, step.moveUserId);
      if (removed.error) throw new Error(removed.error.message ?? "identity_link_delete_failed");
    }
    return;
  }
  const removed = await admin.auth.admin.deleteUser(step.moveUserId);
  if (removed.error) throw new Error(removed.error.message ?? "identity_link_delete_failed");
}

function applyStepToState(state: RestrictingIdentityState, step: DeletionStep): void {
  if (step.op === "insert_tombstone") {
    const existing = state.tombstones.find((row) => row.askSub === step.tombstone.askSub);
    if (existing && existing.formerMoveUserId !== step.tombstone.formerMoveUserId) {
      throw new Error("identity_link_delete_failed");
    }
    if (!existing) state.tombstones.push(structuredClone(step.tombstone));
    return;
  }
  if (step.op === "insert_tombstone_assertions") {
    for (const jti of step.jtis) {
      const existing = state.tombstoneAssertions.find((row) => row.jti === jti);
      if (existing && existing.askSub !== step.askSub) throw new Error("identity_link_delete_failed");
      if (!existing) state.tombstoneAssertions.push({ jti, askSub: step.askSub });
    }
    return;
  }
  if (step.op === "delete_assertions") {
    state.assertions = state.assertions.filter((row) => row.askSub !== step.askSub);
    return;
  }
  if (step.op === "delete_link") {
    const link = state.links.find((row) => row.moveUserId === step.moveUserId);
    if (link && state.assertions.some((row) => row.askSub === link.askSub)) throw new Error("fk_restrict");
    state.links = state.links.filter((row) => row.moveUserId !== step.moveUserId);
    return;
  }
  if (step.op === "delete_saved") {
    state.savedUserIds = state.savedUserIds.filter((id) => id !== step.moveUserId);
    return;
  }
  if (state.links.some((row) => row.moveUserId === step.moveUserId)) throw new Error("fk_restrict");
  state.authUserIds = state.authUserIds.filter((id) => id !== step.moveUserId);
}

function parseLinkRow(row: Record<string, unknown>, userId: string): LinkedIdentity {
  const askSub = row.ask_sub;
  const moveUserId = row.move_user_id;
  const method = row.method;
  const linkedAt = row.linked_at;
  const sessionGeneration = typeof row.session_generation === "number"
    ? row.session_generation
    : Number(row.session_generation);
  const revokedAt = row.revoked_at == null ? null : row.revoked_at;
  if (typeof askSub !== "string" || typeof moveUserId !== "string" || moveUserId !== userId) {
    throw new Error("identity_link_delete_failed");
  }
  if (method !== "verified_ownership" && method !== "new_specialist_account") {
    throw new Error("identity_link_delete_failed");
  }
  if (typeof linkedAt !== "string" || typeof revokedAt !== "string" && revokedAt !== null) {
    throw new Error("identity_link_delete_failed");
  }
  return { askSub, moveUserId, method, sessionGeneration, revokedAt, linkedAt };
}
