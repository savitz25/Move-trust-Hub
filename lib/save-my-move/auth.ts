import 'server-only';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  customerResearchDecisionFromLink,
  type ConsumerLinkState,
  type LinkRead,
  type ResearchDecision,
} from '@/lib/save-my-move/session-generation';

type ResearchUser = { id: string; app_metadata?: unknown };

export async function getAuthenticatedUser() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  const decision = await enforceCustomerResearch(user, supabase);
  if (!decision.ok) {
    await supabase.auth.signOut();
    return null;
  }
  return user;
}

export async function requireAuthenticatedUser() {
  const user = await getAuthenticatedUser();
  if (!user) {
    throw new Error('UNAUTHORIZED');
  }
  return user;
}

export async function enforceCustomerResearch(
  user: ResearchUser,
  sessionClient?: { auth: { getSession: () => Promise<{ data: { session: { access_token?: string } | null } }> } },
): Promise<ResearchDecision> {
  const iat = sessionClient ? await readSessionIat(sessionClient) : null;
  const link = await readConsumerIdentityLink(user);
  return customerResearchDecisionFromLink(user.app_metadata, link, iat);
}

async function readSessionIat(
  sessionClient: { auth: { getSession: () => Promise<{ data: { session: { access_token?: string } | null } }> } },
): Promise<number | null> {
  try {
    const { data } = await sessionClient.auth.getSession();
    return readJwtIat(data.session?.access_token);
  } catch {
    return null;
  }
}

export function readJwtIat(accessToken: string | undefined): number | null {
  if (!accessToken) return null;
  const part = accessToken.split('.')[1];
  if (!part) return null;
  try {
    const json = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as { iat?: unknown };
    return typeof json.iat === 'number' && Number.isInteger(json.iat) ? json.iat : null;
  } catch {
    return null;
  }
}

async function readConsumerIdentityLink(user: ResearchUser): Promise<LinkRead> {
  const federated = isFederated(user.app_metadata);
  try {
    const admin = createAdminClient();
    const { data, error } = await (admin as unknown as {
      from: (table: string) => {
        select: (columns: string) => {
          eq: (column: string, value: string) => {
            maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: { code?: string; message?: string } | null }>;
          };
        };
      };
    }).from('consumer_identity_links')
      .select('method, revoked_at, session_generation, revoked_before_at')
      .eq('move_user_id', user.id)
      .maybeSingle();
    if (error) return missingIdentityStore(error) && !federated ? null : 'unreadable';
    if (!data) return null;
    return normalizeLink(data);
  } catch {
    return federated ? 'unreadable' : null;
  }
}

function isFederated(appMetadata: unknown): boolean {
  const record = appMetadata && typeof appMetadata === 'object' ? appMetadata as Record<string, unknown> : {};
  return record.mth_federated === true || (record.session_generation !== undefined && record.session_generation !== null);
}

function missingIdentityStore(error: { code?: string; message?: string }): boolean {
  const message = error.message ?? '';
  return error.code === '42P01'
    || error.code === 'PGRST205'
    || (/consumer_identity_links/i.test(message) && /does not exist|schema cache/i.test(message));
}

function normalizeLink(row: Record<string, unknown>): ConsumerLinkState | 'unreadable' {
  const method = row.method === 'verified_ownership' || row.method === 'new_specialist_account' ? row.method : null;
  const generation = typeof row.session_generation === 'number' ? row.session_generation : Number(row.session_generation);
  if (!method || !Number.isInteger(generation) || generation < 0) return 'unreadable';
  const revokedBefore = row.revoked_before_at == null ? null : Math.floor(new Date(String(row.revoked_before_at)).getTime() / 1000);
  return {
    method,
    revoked: row.revoked_at != null,
    sessionGeneration: generation,
    revokedBeforeAt: revokedBefore != null && Number.isFinite(revokedBefore) ? revokedBefore : null,
  };
}
