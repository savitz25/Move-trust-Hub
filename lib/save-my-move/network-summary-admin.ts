import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import {
  identityIlikeExact,
  isMissingIdentityColumn,
  normalizeIdentityToken,
  tombstoneConsumeDecision,
} from "@/lib/save-my-move/linked-account-deletion";
import { countMoveAccount, resolveActiveMoveLink, type CountClient, type SummaryPorts } from "@/lib/save-my-move/network-summary";
import { productionRevocationPorts } from "@/lib/save-my-move/specialist-revocation-admin";

type QueryError = { code?: string; message?: string } | null;
type Single = { maybeSingle: () => Promise<{ data: unknown; error: QueryError }> };
type Admin = {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => Single;
      ilike: (column: string, value: string) => Single;
    };
  };
  auth: {
    admin: {
      getUserById: (id: string) => Promise<{ data: { user: { id?: string } | null }; error: { message?: string; status?: number } | null }>;
    };
  };
};

async function lookupNormalized(admin: Admin, table: string, keyColumn: string, rawColumn: string, value: string) {
  const byKey = await admin.from(table).select(rawColumn).eq(keyColumn, normalizeIdentityToken(value)).maybeSingle();
  if (!isMissingIdentityColumn(byKey.error)) return byKey;
  return admin.from(table).select(rawColumn).ilike(rawColumn, identityIlikeExact(value)).maybeSingle();
}

/**
 * Production ports for POST /api/specialist-identity/summary.
 * Reads only, plus the existing consumed_assertions insert that production
 * revoke already uses (primary key on jti, so replay protection is atomic
 * across instances). No table, RPC or migration is added.
 */
export function productionSummaryPorts(): SummaryPorts {
  const admin = createAdminClient() as unknown as Admin;
  const revocation = productionRevocationPorts();
  return {
    resolveLink: (askSub) => resolveActiveMoveLink(askSub, {
      async subjectTombstone(subject) {
        const found = await lookupNormalized(admin, "consumer_identity_tombstones", "ask_sub_key", "ask_sub", subject);
        return tombstoneConsumeDecision({
          askSub: subject,
          jti: "",
          subjectError: found.error,
          subjectRow: found.data,
          jtiError: null,
          jtiRow: null,
        });
      },
      async readLinkRow(subject) {
        const { data, error } = await admin.from("consumer_identity_links")
          .select("ask_sub, move_user_id, method, revoked_at")
          .eq("ask_sub", subject)
          .maybeSingle();
        if (error) throw error;
        return data;
      },
      async moveUserExists(moveUserId) {
        const user = await admin.auth.admin.getUserById(moveUserId);
        if (user.error) {
          if (user.error.status === 404) return "missing";
          throw user.error;
        }
        return user.data.user?.id === moveUserId ? "found" : "missing";
      },
    }),
    consumeAssertion: (input) => revocation.consumeAssertion(input),
    countForMoveUser: (moveUserId) => countMoveAccount(admin as unknown as CountClient, moveUserId),
  };
}
