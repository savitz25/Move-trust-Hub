import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  IDENTITY_UNDO_ABORT,
  assertIdentityUndoAllowed,
  assertIdentityUndoScript,
  executableSql,
} from "./identity-undo-guard";
import {
  type AccountDeletionTombstone,
  type EqBuilder,
  type EqResult,
  type LinkedDeletionAdmin,
  type LinkedIdentity,
  type RestrictingIdentityState,
  applyDeletionPlan,
  assertionReplayDecision,
  deleteLinkedConsumerAccount,
  planLinkedAccountDeletion,
  relinkDecision,
  tombstoneConsumeDecision,
} from "./linked-account-deletion";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const USER_ID = "11111111-1111-4111-8111-111111111111";
const NOW = "2026-12-26T00:00:00.000Z";
const REVOKED_AT = "2026-12-01T00:00:00.000Z";
const LINKED_AT = "2026-11-01T00:00:00.000Z";

function readRepo(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

function link(overrides: Partial<LinkedIdentity> = {}): LinkedIdentity {
  return {
    askSub: "ask-subject",
    moveUserId: USER_ID,
    method: "verified_ownership",
    sessionGeneration: 4,
    revokedAt: null,
    linkedAt: LINKED_AT,
    ...overrides,
  };
}

function emptyState(overrides: Partial<RestrictingIdentityState> = {}): RestrictingIdentityState {
  return {
    fkDeleteAction: "r",
    links: [],
    assertions: [],
    tombstones: [],
    tombstoneAssertions: [],
    savedUserIds: [USER_ID],
    authUserIds: [USER_ID],
    ...overrides,
  };
}

test("linked deletion tombstones before it removes the link or the auth user", () => {
  const row = link({ revokedAt: REVOKED_AT });
  const steps = planLinkedAccountDeletion({
    moveUserId: USER_ID,
    nowIso: NOW,
    link: row,
    assertionJtis: ["assertion-jti"],
  });
  assert.deepEqual(steps.map((step) => step.op), [
    "insert_tombstone",
    "insert_tombstone_assertions",
    "delete_assertions",
    "delete_link",
    "delete_saved",
    "delete_auth_user",
  ]);
  const state = emptyState({
    links: [row],
    assertions: [{ jti: "assertion-jti", askSub: "ask-subject" }],
  });
  applyDeletionPlan(state, steps);
  assert.equal(state.links.length, 0);
  assert.equal(state.assertions.length, 0);
  assert.deepEqual(state.savedUserIds, []);
  assert.deepEqual(state.authUserIds, []);
  assert.equal(state.tombstones.length, 1);
  const tombstone = state.tombstones[0] as AccountDeletionTombstone;
  assert.equal(tombstone.formerMoveUserId, USER_ID);
  assert.equal(tombstone.revokedAt, REVOKED_AT);
  assert.equal(tombstone.reason, "account_deleted");
  assert.deepEqual([...tombstone.assertionJtis], ["assertion-jti"]);
  assert.equal(assertionReplayDecision(state, { jti: "assertion-jti", askSub: "ask-subject" }), "replay");
  assert.equal(assertionReplayDecision(state, { jti: "other-jti", askSub: "ask-subject" }), "replay");
  assert.equal(relinkDecision(state, "ask-subject"), "LINK_REVOKED");
});

test("an active link is revoked on the tombstone and a direct user delete is refused", () => {
  const row = link();
  const original = emptyState({
    links: [row],
    assertions: [{ jti: "assertion-jti", askSub: row.askSub }],
  });
  const blocked = structuredClone(original);
  assert.throws(
    () => applyDeletionPlan(blocked, [{ op: "delete_auth_user", moveUserId: USER_ID }]),
    /fk_restrict/,
  );
  assert.equal(blocked.links.length, 1);
  assert.deepEqual(blocked.authUserIds, [USER_ID]);
  assert.equal(blocked.tombstones.length, 0);

  const deleted = structuredClone(original);
  applyDeletionPlan(deleted, planLinkedAccountDeletion({
    moveUserId: USER_ID,
    nowIso: NOW,
    link: row,
    assertionJtis: ["assertion-jti"],
  }));
  assert.equal(deleted.tombstones[0]?.revokedAt, NOW);
  assert.equal(assertionReplayDecision(deleted, { jti: "assertion-jti", askSub: "other-subject" }), "replay");
});

test("deletion refuses to run when the foreign key is not ON DELETE RESTRICT", () => {
  const row = link();
  const state = emptyState({
    fkDeleteAction: "c",
    links: [row],
    assertions: [{ jti: "assertion-jti", askSub: row.askSub }],
  });
  const steps = planLinkedAccountDeletion({
    moveUserId: USER_ID,
    nowIso: NOW,
    link: row,
    assertionJtis: ["assertion-jti"],
  });
  assert.throws(() => applyDeletionPlan(state, steps), /identity_fk_restrict_required/);
  assert.equal(state.links.length, 1);
  assert.equal(state.tombstones.length, 0);
  assert.deepEqual(state.authUserIds, [USER_ID]);
});

test("an unlinked account deletes without a tombstone", () => {
  const steps = planLinkedAccountDeletion({
    moveUserId: USER_ID,
    nowIso: NOW,
    link: null,
    assertionJtis: [],
  });
  assert.deepEqual(steps.map((step) => step.op), ["delete_saved", "delete_auth_user"]);
  const state = emptyState();
  applyDeletionPlan(state, steps);
  assert.equal(state.tombstones.length, 0);
  assert.deepEqual(state.authUserIds, []);
});

test("identity drafts keep ON DELETE RESTRICT and the gate 3 tombstone has no auth.users foreign key", () => {
  const identity = executableSql(readRepo("supabase/drafts/mth-unified-move-007-identity-rls-v2-NOT-APPLIED.sql"));
  const gate = executableSql(readRepo("supabase/drafts/mth-gate3-linked-deletion-NOT-APPLIED.sql"));
  assert.match(identity, /consumer_identity_links_move_user_id_fkey/);
  assert.match(identity, /ON DELETE RESTRICT/);
  assert.doesNotMatch(identity, /on\s+delete\s+cascade/i);
  assert.match(gate, /identity_fk_restrict_required/);
  assert.match(gate, /IS DISTINCT FROM 'r'/);
  assert.match(gate, /identity_replay_refused/);
  assert.match(gate, /LINK_REVOKED/);
  assert.match(gate, /ON DELETE RESTRICT/);
  assert.doesNotMatch(gate, /on\s+delete\s+cascade/i);
  assert.doesNotMatch(gate, /DROP CONSTRAINT[^;]*consumer_identity_links_move_user_id_fkey/i);
  const tombstoneTable = gate.slice(
    gate.indexOf("CREATE TABLE IF NOT EXISTS public.consumer_identity_tombstones"),
    gate.indexOf("CREATE TABLE IF NOT EXISTS public.consumer_identity_tombstone_assertions"),
  );
  assert.match(tombstoneTable, /former_move_user_id uuid NOT NULL/);
  assert.doesNotMatch(tombstoneTable, /references\s+auth\.users/i);
  assert.match(readRepo("supabase/drafts/mth-gate3-linked-deletion-NOT-APPLIED.sql"), /STATUS: NOT APPLIED/);
});

test("legacy identity undo aborts when any live or revoked identity row exists", () => {
  const sql = readRepo("supabase/drafts/ROLLBACK-mth-unified-move-007-identity-rls-v2.sql");
  assert.match(sql, /HARD GUARD/);
  assertIdentityUndoScript(sql);
  assert.throws(() => assertIdentityUndoAllowed({ links: 1, assertions: 0, tombstones: 0 }), new RegExp(IDENTITY_UNDO_ABORT));
  assert.throws(() => assertIdentityUndoAllowed({ links: 0, assertions: 2, tombstones: 0 }), new RegExp(IDENTITY_UNDO_ABORT));
  assert.throws(() => assertIdentityUndoAllowed({ links: 0, assertions: 0, tombstones: 1 }), new RegExp(IDENTITY_UNDO_ABORT));
  assert.throws(() => assertIdentityUndoAllowed({ links: 0, assertions: 0, tombstones: 0, tombstoneAssertions: 1 }), new RegExp(IDENTITY_UNDO_ABORT));
  assert.doesNotThrow(() => assertIdentityUndoAllowed({ links: 0, assertions: 0, tombstones: 0, tombstoneAssertions: 0 }));
  assert.throws(() => assertIdentityUndoScript(`${sql}\nDROP TABLE public.consumer_identity_links;`), /identity_undo_destructive_sql/);
  assert.throws(() => assertIdentityUndoScript("select 1;"), /identity_undo_guard_missing/);
});

test("account deletion delegates to the tombstone flow and does not weaken the foreign key", () => {
  const account = readRepo("actions/account.ts");
  const consume = readRepo("lib/save-my-move/specialist-revocation-admin.ts");
  assert.match(account, /deleteLinkedConsumerAccount/);
  assert.doesNotMatch(account, /from\('consumed_assertions'\)/);
  assert.doesNotMatch(account, /on\s+delete\s+cascade/i);
  const consumeBody = consume.slice(consume.indexOf("async consumeAssertion"), consume.indexOf("async readLink"));
  assert.ok(consumeBody.indexOf("consumer_identity_tombstones") >= 0);
  assert.ok(consumeBody.indexOf("consumer_identity_tombstones") < consumeBody.indexOf('from("consumed_assertions")'));
});

test("tombstone consume decision refuses a deleted subject or jti and ignores a missing draft", () => {
  assert.equal(tombstoneConsumeDecision({
    subjectError: null,
    subjectRow: { ask_sub: "ask-subject" },
    jtiError: null,
    jtiRow: null,
  }), "replay");
  assert.equal(tombstoneConsumeDecision({
    subjectError: null,
    subjectRow: null,
    jtiError: null,
    jtiRow: { jti: "assertion-jti" },
  }), "replay");
  assert.equal(tombstoneConsumeDecision({
    subjectError: null,
    subjectRow: null,
    jtiError: null,
    jtiRow: null,
  }), "clear");
  assert.equal(tombstoneConsumeDecision({
    subjectError: { code: "42P01", message: 'relation "public.consumer_identity_tombstones" does not exist' },
    subjectRow: null,
    jtiError: null,
    jtiRow: null,
  }), "absent");
  assert.equal(tombstoneConsumeDecision({
    subjectError: { code: "57014", message: "canceling statement due to statement timeout" },
    subjectRow: null,
    jtiError: null,
    jtiRow: null,
  }), "error");
});

type Stored = {
  link: Record<string, unknown> | null;
  assertions: Record<string, unknown>[];
  tombstones: Record<string, unknown>[];
  tombstoneJtis: Record<string, unknown>[];
  userDeleted: boolean;
};

function deletionAdmin(options: {
  userId: string;
  rpc?: "missing" | "tombstoned" | "empty" | "restrict";
  link?: Record<string, unknown> | null;
  linkMissing?: boolean;
  assertions?: Record<string, unknown>[];
  tombstoneMissing?: boolean;
  failDeleteAssertionsOnce?: boolean;
}): LinkedDeletionAdmin & { ops: string[]; stored: Stored } {
  const ops: string[] = [];
  const stored: Stored = {
    link: options.link === undefined ? null : options.link,
    assertions: [...(options.assertions ?? [])],
    tombstones: [],
    tombstoneJtis: [],
    userDeleted: false,
  };
  let assertionDeletes = 0;
  const selectEq = (table: string, column: string, value: string): EqBuilder => {
    const promise: Promise<EqResult> = Promise.resolve().then(() => {
      ops.push(`select:${table}`);
      if (options.linkMissing && (table === "consumer_identity_links" || table === "consumed_assertions")) {
        return {
          data: [],
          error: { code: "42P01", message: `relation "public.${table}" does not exist` },
        };
      }
      const rows = table === "consumer_identity_links"
        ? (stored.link && stored.link[column] === value ? [stored.link] : [])
        : table === "consumed_assertions"
          ? stored.assertions.filter((row) => row[column] === value)
          : table === "consumer_identity_tombstones"
            ? stored.tombstones.filter((row) => row[column] === value)
            : table === "consumer_identity_tombstone_assertions"
              ? stored.tombstoneJtis.filter((row) => row[column] === value)
              : [];
      return { data: rows, error: null };
    });
    return Object.assign(promise, {
      maybeSingle: async () => {
        const result = await promise;
        if (result.error) return { data: null, error: result.error };
        const rows = result.data as Record<string, unknown>[];
        return { data: rows[0] ?? null, error: null };
      },
    });
  };
  return {
    ops,
    stored,
    from(table: string) {
      return {
        select() {
          return { eq: (column: string, value: string) => selectEq(table, column, value) };
        },
        async insert(row) {
          ops.push(`insert:${table}`);
          const missing = table === "consumer_identity_tombstones" && options.tombstoneMissing;
          if (missing) {
            return { error: { code: "42P01", message: `relation "public.${table}" does not exist` } };
          }
          const rows = Array.isArray(row) ? [...row] : [row];
          const target = table === "consumer_identity_tombstones" ? stored.tombstones : stored.tombstoneJtis;
          const key = table === "consumer_identity_tombstones" ? "ask_sub" : "jti";
          for (const item of rows) {
            if (target.some((existing) => existing[key] === item[key])) return { error: { code: "23505", message: "duplicate key" } };
          }
          target.push(...rows.map((item) => ({ ...item })));
          return { error: null };
        },
        delete() {
          return {
            async eq(column: string, value: string) {
              ops.push(`delete:${table}`);
              if (table === "consumed_assertions") {
                assertionDeletes += 1;
                if (options.failDeleteAssertionsOnce && assertionDeletes === 1) {
                  return { error: { message: "canceling statement" } };
                }
                stored.assertions = stored.assertions.filter((row) => row[column] !== value);
              }
              if (table === "consumer_identity_links" && stored.link && stored.link[column] === value) stored.link = null;
              return { error: null };
            },
          };
        },
      };
    },
    async rpc(fn: string) {
      ops.push(`rpc:${fn}`);
      if (options.rpc === "restrict") return { data: null, error: { message: "identity_fk_restrict_required" } };
      if (options.rpc === "empty") return { data: null, error: null };
      if (options.rpc === "tombstoned") {
        if (stored.link) {
          stored.tombstones.push({
            ask_sub: stored.link.ask_sub,
            former_move_user_id: stored.link.move_user_id,
          });
          for (const row of stored.assertions) stored.tombstoneJtis.push({ jti: row.jti, ask_sub: row.ask_sub });
          stored.assertions = [];
          stored.link = null;
        }
        return { data: options.link?.ask_sub ?? null, error: null };
      }
      return {
        data: null,
        error: {
          code: "PGRST202",
          message: "Could not find the function public.mth_tombstone_linked_identity in the schema cache",
        },
      };
    },
    auth: {
      admin: {
        async deleteUser(id: string) {
          ops.push("deleteUser");
          if (stored.link && stored.link.move_user_id === id) {
            return { error: { message: 'violates foreign key constraint "consumer_identity_links_move_user_id_fkey"' } };
          }
          stored.userDeleted = true;
          return { error: null };
        },
      },
    },
  };
}

function dbLink(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ask_sub: "ask-subject",
    move_user_id: USER_ID,
    method: "verified_ownership",
    session_generation: 4,
    revoked_at: REVOKED_AT,
    linked_at: LINKED_AT,
    ...overrides,
  };
}

test("admin deletion of a linked account keeps RESTRICT, writes the tombstone, and then deletes the user", async () => {
  const admin = deletionAdmin({
    userId: USER_ID,
    link: dbLink(),
    assertions: [{ jti: "assertion-jti", ask_sub: "ask-subject" }],
  });
  const result = await deleteLinkedConsumerAccount(admin, USER_ID, NOW);
  assert.deepEqual(result, { deleted: true, tombstoned: true });
  const insertTombstone = admin.ops.indexOf("insert:consumer_identity_tombstones");
  const insertJti = admin.ops.indexOf("insert:consumer_identity_tombstone_assertions");
  const deleteAssertions = admin.ops.indexOf("delete:consumed_assertions");
  const deleteLink = admin.ops.indexOf("delete:consumer_identity_links");
  const deleteUser = admin.ops.indexOf("deleteUser");
  assert.ok(insertTombstone >= 0 && insertTombstone < insertJti);
  assert.ok(insertJti < deleteAssertions && deleteAssertions < deleteLink && deleteLink < deleteUser);
  assert.equal(admin.stored.link, null);
  assert.equal(admin.stored.assertions.length, 0);
  assert.equal(admin.stored.userDeleted, true);
  assert.equal(admin.stored.tombstones[0]?.revoked_at, REVOKED_AT);
  assert.deepEqual(admin.stored.tombstones[0]?.assertion_jtis, ["assertion-jti"]);
  assert.equal(tombstoneConsumeDecision({
    subjectError: null,
    subjectRow: admin.stored.tombstones[0] ?? null,
    jtiError: null,
    jtiRow: null,
  }), "replay");
  assert.equal(tombstoneConsumeDecision({
    subjectError: null,
    subjectRow: null,
    jtiError: null,
    jtiRow: admin.stored.tombstoneJtis[0] ?? null,
  }), "replay");
  for (const [table] of [
    ["saved_inventories"],
    ["saved_movers"],
    ["saved_comparisons"],
    ["saved_move_plans"],
    ["user_profiles"],
  ]) {
    assert.ok(admin.ops.includes(`delete:${table}`));
    assert.ok(admin.ops.indexOf(`delete:${table}`) > deleteLink);
    assert.ok(admin.ops.indexOf(`delete:${table}`) < deleteUser);
  }
});

test("a linked account is kept when the tombstone table is missing or the foreign key is not RESTRICT", async () => {
  const missing = deletionAdmin({
    userId: USER_ID,
    link: dbLink({ revoked_at: null }),
    assertions: [{ jti: "assertion-jti", ask_sub: "ask-subject" }],
    tombstoneMissing: true,
  });
  await assert.rejects(deleteLinkedConsumerAccount(missing, USER_ID, NOW), /identity_tombstone_required/);
  assert.equal(missing.stored.userDeleted, false);
  assert.ok(missing.stored.link);
  assert.equal(missing.ops.includes("deleteUser"), false);

  const restrict = deletionAdmin({ userId: USER_ID, rpc: "restrict", link: dbLink() });
  await assert.rejects(deleteLinkedConsumerAccount(restrict, USER_ID, NOW), /identity_fk_restrict_required/);
  assert.equal(restrict.ops.includes("deleteUser"), false);
  assert.ok(restrict.stored.link);
});

test("a missing identity draft still deletes an unlinked auth user, and the rpc path does not delete the link twice", async () => {
  const unlinked = deletionAdmin({ userId: USER_ID, linkMissing: true });
  const missingDraft = await deleteLinkedConsumerAccount(unlinked, USER_ID, NOW);
  assert.deepEqual(missingDraft, { deleted: true, tombstoned: false });
  assert.equal(unlinked.stored.userDeleted, true);
  assert.equal(unlinked.ops.includes("insert:consumer_identity_tombstones"), false);

  const rpc = deletionAdmin({
    userId: USER_ID,
    rpc: "tombstoned",
    link: dbLink(),
    assertions: [{ jti: "assertion-jti", ask_sub: "ask-subject" }],
  });
  const tombstoned = await deleteLinkedConsumerAccount(rpc, USER_ID, NOW);
  assert.deepEqual(tombstoned, { deleted: true, tombstoned: true });
  assert.equal(rpc.ops.includes("delete:consumer_identity_links"), false);
  assert.equal(rpc.stored.userDeleted, true);
  assert.equal(rpc.stored.link, null);
  assert.equal(tombstoneConsumeDecision({
    subjectError: null,
    subjectRow: rpc.stored.tombstones[0] ?? null,
    jtiError: null,
    jtiRow: null,
  }), "replay");
});

test("a partial linked delete can be retried without dropping the tombstone or the auth user early", async () => {
  const admin = deletionAdmin({
    userId: USER_ID,
    link: dbLink(),
    assertions: [{ jti: "assertion-jti", ask_sub: "ask-subject" }],
    failDeleteAssertionsOnce: true,
  });
  await assert.rejects(deleteLinkedConsumerAccount(admin, USER_ID, NOW), /identity_link_delete_failed/);
  assert.equal(admin.stored.userDeleted, false);
  assert.ok(admin.stored.link);
  assert.equal(admin.stored.tombstones.length, 1);
  const retried = await deleteLinkedConsumerAccount(admin, USER_ID, NOW);
  assert.deepEqual(retried, { deleted: true, tombstoned: true });
  assert.equal(admin.stored.link, null);
  assert.equal(admin.stored.assertions.length, 0);
  assert.equal(admin.stored.userDeleted, true);
  assert.equal(admin.stored.tombstones.length, 1);
});
