import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import {
  appMetadataWriteForGoTrueMerge,
  type RevocationPorts,
  type SpecialistLinkRecord,
} from "@/lib/save-my-move/specialist-revocation";
import {
  identityIlikeExact,
  isMissingDbRelation,
  isMissingIdentityColumn,
  normalizeIdentityToken,
  tombstoneConsumeDecision,
} from "@/lib/save-my-move/linked-account-deletion";
import type { ProductionConsumePorts } from "@/lib/save-my-move/specialist-identity-production";

const PRODUCTION_MOVE_AUDIENCE = "https://www.movetrusthub.com";

type QueryError = { code?: string; message?: string } | null;

type Admin = {
  from: (table: string) => {
    insert: (row: Record<string, unknown>) => {
      select: (columns: string) => Promise<{ data: unknown; error: QueryError }>;
    };
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        maybeSingle: () => Promise<{ data: unknown; error: QueryError }>;
      };
      ilike: (column: string, value: string) => {
        maybeSingle: () => Promise<{ data: unknown; error: QueryError }>;
      };
    };
    update: (row: Record<string, unknown>) => {
      eq: (column: string, value: string) => {
        is: (column: string, value: null) => {
          select: (columns: string) => Promise<{ data: unknown; error: QueryError }>;
        };
      };
    };
  };
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>;
  auth: {
    admin: {
      getUserById: (id: string) => Promise<{ data: { user: { app_metadata?: Record<string, unknown> } | null }; error: { message?: string } | null }>;
      updateUserById: (id: string, attrs: { app_metadata: Record<string, unknown> }) => Promise<{ error: { message?: string } | null }>;
    };
  };
};

async function lookupNormalized(
  admin: Admin,
  table: string,
  keyColumn: string,
  rawColumn: string,
  value: string,
): Promise<{ data: unknown; error: QueryError }> {
  const byKey = await admin.from(table).select(rawColumn).eq(keyColumn, normalizeIdentityToken(value)).maybeSingle();
  if (!isMissingIdentityColumn(byKey.error)) return byKey;
  return admin.from(table).select(rawColumn).ilike(rawColumn, identityIlikeExact(value)).maybeSingle();
}

/**
 * Production ports for specialist revocation.
 * This function is not called unless a production verification key is configured.
 * It does not delete saved research.
 */
export function productionRevocationPorts(): RevocationPorts {
  const admin = createAdminClient() as unknown as Admin;
  return {
    async consumeAssertion(input) {
      const subject = await lookupNormalized(
        admin,
        "consumer_identity_tombstones",
        "ask_sub_key",
        "ask_sub",
        input.askSub,
      );
      const jtiHit = await lookupNormalized(
        admin,
        "consumer_identity_tombstone_assertions",
        "jti_key",
        "jti",
        input.jti,
      );
      const decision = tombstoneConsumeDecision({
        askSub: input.askSub,
        jti: input.jti,
        subjectError: subject.error,
        subjectRow: subject.data,
        jtiError: jtiHit.error,
        jtiRow: jtiHit.data,
      });
      if (decision === "error") throw subject.error ?? jtiHit.error ?? new Error("assertion_consume_failed");
      if (decision === "replay") return "replay";
      const { data, error } = await admin.from("consumed_assertions").insert({
        jti: input.jti,
        ask_sub: input.askSub,
        audience: PRODUCTION_MOVE_AUDIENCE,
        expires_at: input.expiresAt,
      }).select("jti");
      if (error?.code === "23505") return "replay";
      if (error) throw error;
      if (!Array.isArray(data) || data.length !== 1) throw new Error("assertion_consume_failed");
      return "new";
    },
    async readLink(askSub) {
      const { data, error } = await admin.from("consumer_identity_links")
        .select("ask_sub, move_user_id, method, session_generation, revoked_at")
        .eq("ask_sub", askSub)
        .maybeSingle();
      if (error) throw error;
      if (!data || typeof data !== "object") return null;
      const row = data as Record<string, unknown>;
      const moveUserId = typeof row.move_user_id === "string" ? row.move_user_id : "";
      const method = row.method === "verified_ownership" || row.method === "new_specialist_account" ? row.method : null;
      const sessionGeneration = typeof row.session_generation === "number" ? row.session_generation : Number(row.session_generation);
      if (!method || !moveUserId || !Number.isInteger(sessionGeneration)) throw new Error("link_unreadable");
      const user = await admin.auth.admin.getUserById(moveUserId);
      if (user.error || !user.data.user) throw user.error ?? new Error("link_unreadable");
      const link: SpecialistLinkRecord = {
        askSub,
        moveUserId,
        method,
        sessionGeneration,
        revokedAt: typeof row.revoked_at === "string" ? row.revoked_at : null,
        appMetadata: user.data.user.app_metadata ?? {},
      };
      return link;
    },
    async writeLink(update) {
      const { data, error } = await admin.from("consumer_identity_links").update({
        session_generation: update.sessionGeneration,
        revoked_before_at: update.revokedBeforeAt,
        revoked_at: update.revokedAt,
      }).eq("ask_sub", update.askSub).is("revoked_at", null).select("ask_sub");
      if (error || !Array.isArray(data) || data.length !== 1) throw error ?? new Error("link_write_failed");
    },
    async writeMetadata(moveUserId, metadata) {
      const { error } = await admin.auth.admin.updateUserById(moveUserId, {
        app_metadata: appMetadataWriteForGoTrueMerge(metadata),
      });
      if (error) throw error;
    },
    async globalSignOut(moveUserId) {
      const { error } = await admin.rpc("mth_revoke_move_sessions", { p_user_id: moveUserId });
      if (error) throw error;
    },
    async invalidateHandoffs(moveUserId, nowIso) {
      const { data, error } = await admin.from("network_auth_handoffs")
        .update({ used_at: nowIso })
        .eq("user_id", moveUserId)
        .is("used_at", null)
        .select("id");
      if (error) throw error;
      return Array.isArray(data) ? data.length : 0;
    },
  };
}

/**
 * Production continuation redeem ports. A missing identity table fails closed.
 * This does not delete saved research and does not grant table access.
 */
export function productionConsumePorts(): ProductionConsumePorts {
  const admin = createAdminClient() as unknown as Admin;
  return {
    async tombstoneDecision(askSub, jti) {
      const subject = await lookupNormalized(admin, "consumer_identity_tombstones", "ask_sub_key", "ask_sub", askSub);
      const jtiHit = await lookupNormalized(admin, "consumer_identity_tombstone_assertions", "jti_key", "jti", jti);
      const decision = tombstoneConsumeDecision({
        askSub,
        jti,
        subjectError: subject.error,
        subjectRow: subject.data,
        jtiError: jtiHit.error,
        jtiRow: jtiHit.data,
      });
      if (decision === "replay") return "replay";
      if (decision === "clear") return "clear";
      return "error";
    },
    async linkRevocation(askSub) {
      const found = await admin.from("consumer_identity_links")
        .select("ask_sub, revoked_at")
        .ilike("ask_sub", identityIlikeExact(askSub))
        .maybeSingle();
      if (found.error) {
        if (isMissingDbRelation(found.error, "consumer_identity_links")) return "error";
        return "error";
      }
      if (!found.data || typeof found.data !== "object") return "clear";
      const revokedAt = (found.data as Record<string, unknown>).revoked_at;
      return typeof revokedAt === "string" && revokedAt.length > 0 ? "revoked" : "clear";
    },
    async consumeJti(askSub, jti, expiresAt) {
      const { data, error } = await admin.from("consumed_assertions").insert({
        jti,
        ask_sub: askSub,
        audience: PRODUCTION_MOVE_AUDIENCE,
        expires_at: expiresAt,
      }).select("jti");
      if (error?.code === "23505") return "replay";
      if (error || !Array.isArray(data) || data.length !== 1) return "error";
      return "new";
    },
  };
}
