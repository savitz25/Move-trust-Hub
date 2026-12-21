import 'server-only';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  classifyIdentityLinkRead,
  customerResearchDecisionFromLink,
  isFederatedMetadata,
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
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    // No admin client is configured. Native Move sign-in stays available.
    // A federated claim cannot be checked, so it fails closed.
    return isFederatedMetadata(user.app_metadata) ? 'query_failed' : null;
  }
  try {
    const { data, error } = await (admin as unknown as {
      from: (table: string) => {
        select: (columns: string) => {
          eq: (column: string, value: string) => {
            maybeSingle: () => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
          };
        };
      };
    }).from('consumer_identity_links')
      .select('method, revoked_at, session_generation, revoked_before_at')
      .eq('move_user_id', user.id)
      .maybeSingle();
    return classifyIdentityLinkRead({ data, error });
  } catch {
    return 'query_failed';
  }
}
