import 'server-only';

import { cookies } from 'next/headers';

import { enforceCustomerResearch } from '@/lib/save-my-move/auth';
import {
  classifyAuthSessionRead,
  classifyRevocationForSilentEntry,
  hasSpecialistAuthCookie,
  type SilentEntrySession,
  type SilentEntryVerifiedUser,
} from '@/lib/save-my-move/silent-entry';
import { createClient } from '@/lib/supabase/server';

/**
 * Verified specialist session for silent entry.
 * A missing auth cookie is signed out without calling getUser.
 * This reader does not sign the user out. An unreadable session or
 * revocation store preserves the existing identity.
 */
export async function readSilentEntrySession(): Promise<SilentEntrySession> {
  const jar = await cookies();
  const cookiePresent = hasSpecialistAuthCookie(jar.getAll().map((cookie) => cookie.name));
  if (!cookiePresent) {
    return { state: 'signed-out', reason: 'missing' };
  }

  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch {
    return { state: 'indeterminate', reason: 'session_unread' };
  }

  let user: SilentEntryVerifiedUser | null = null;
  let failure: unknown = null;
  try {
    const result = await supabase.auth.getUser();
    const account = result.data.user;
    user = account
      ? { id: account.id, email: account.email, app_metadata: account.app_metadata }
      : null;
    failure = result.error;
  } catch (thrown) {
    const classified = classifyAuthSessionRead({ cookiePresent: true, userPresent: false, thrown });
    if (classified.outcome === 'signed-out') return { state: 'signed-out', reason: classified.reason };
    return { state: 'indeterminate', reason: 'session_unread' };
  }

  const classified = classifyAuthSessionRead({
    cookiePresent: true,
    userPresent: user != null,
    error: failure,
  });
  if (classified.outcome === 'signed-out') return { state: 'signed-out', reason: classified.reason };
  if (classified.outcome !== 'continue' || !user) {
    return { state: 'indeterminate', reason: 'session_unread' };
  }

  try {
    const decision = await enforceCustomerResearch(user, supabase);
    const revocation = classifyRevocationForSilentEntry(decision);
    if (revocation.state === 'verified') return { state: 'verified', user };
    return revocation;
  } catch {
    return { state: 'indeterminate', reason: 'revocation_unread' };
  }
}
