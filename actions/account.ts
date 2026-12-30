'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireAuthenticatedUser } from '@/lib/save-my-move/auth';
import { markAccountPlanRelease } from '@/lib/save-my-move/account-plan-release.server';
import { ensureUserProfile } from '@/lib/save-my-move/ensure-user-profile';

/** Create user_profiles on first Google ID-token or magic-link sign-in. */
export async function ensureUserProfileAction() {
  const user = await requireAuthenticatedUser();
  const supabase = await createClient();
  await ensureUserProfile(supabase, user);
}

export async function updateEmailPreferencesAction(input: {
  marketingOptIn: boolean;
  moverAlertsOptIn: boolean;
}) {
  const user = await requireAuthenticatedUser();
  const supabase = await createClient();
  const { error } = await supabase
    .from('user_profiles')
    .update({
      marketing_opt_in: input.marketingOptIn,
      mover_alerts_opt_in: input.moverAlertsOptIn,
    })
    .eq('id', user.id);
  if (error) throw new Error(error.message);
  revalidatePath('/my-move');
}

export async function exportAccountDataAction() {
  const user = await requireAuthenticatedUser();
  const supabase = await createClient();

  const [profile, inventories, movers, comparisons, plans] = await Promise.all([
    supabase.from('user_profiles').select('*').eq('id', user.id).maybeSingle(),
    supabase.from('saved_inventories').select('*').eq('user_id', user.id),
    supabase.from('saved_movers').select('*').eq('user_id', user.id),
    supabase.from('saved_comparisons').select('*').eq('user_id', user.id),
    supabase.from('saved_move_plans').select('*').eq('user_id', user.id),
  ]);

  return {
    exportedAt: new Date().toISOString(),
    email: user.email,
    profile: profile.data,
    savedInventories: inventories.data ?? [],
    savedMovers: movers.data ?? [],
    savedComparisons: comparisons.data ?? [],
    savedMovePlans: plans.data ?? [],
  };
}

export async function deleteAccountAction() {
  const user = await requireAuthenticatedUser();
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    throw new Error('Account deletion unavailable');
  }

  // Belt-and-suspenders: explicit deletes before auth user removal.
  // FKs on auth.users also cascade (user_profiles, saved_inventories,
  // saved_movers, saved_comparisons) — see 20260712190000_save_my_move.sql.
  const userId = user.id;
  // The identity link is removed explicitly before the auth user. ON DELETE
  // RESTRICT would block deleteUser while a tombstone still points at it.
  // A missing identity table means the draft has not been applied.
  const identity = await (admin as unknown as {
    from: (table: string) => {
      select: (columns: string) => {
        eq: (column: string, value: string) => {
          maybeSingle: () => Promise<{ data: { ask_sub?: string } | null; error: { code?: string; message?: string } | null }>;
        };
      };
      delete: () => { eq: (column: string, value: string) => Promise<{ error: { code?: string; message?: string } | null }> };
    };
  }).from('consumer_identity_links').select('ask_sub').eq('move_user_id', userId).maybeSingle();
  if (identity.error && !missingIdentityTable(identity.error)) {
    throw new Error('identity_link_delete_failed');
  }
  if (identity.data?.ask_sub) {
    const assertions = await (admin as unknown as {
      from: (table: string) => { delete: () => { eq: (column: string, value: string) => Promise<{ error: { message?: string } | null }> } };
    }).from('consumed_assertions').delete().eq('ask_sub', identity.data.ask_sub);
    if (assertions.error && !missingIdentityTable(assertions.error)) throw new Error('identity_link_delete_failed');
    const removed = await (admin as unknown as {
      from: (table: string) => { delete: () => { eq: (column: string, value: string) => Promise<{ error: { message?: string } | null }> } };
    }).from('consumer_identity_links').delete().eq('move_user_id', userId);
    if (removed.error) throw new Error('identity_link_delete_failed');
  }
  const deleteErrors = await Promise.all([
    admin.from('saved_inventories').delete().eq('user_id', userId),
    admin.from('saved_movers').delete().eq('user_id', userId),
    admin.from('saved_comparisons').delete().eq('user_id', userId),
    admin.from('saved_move_plans').delete().eq('user_id', userId),
    admin.from('user_profiles').delete().eq('id', userId),
  ]);
  const firstDeleteError = deleteErrors.find((r) => r.error)?.error;
  if (firstDeleteError) throw new Error(firstDeleteError.message);

  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) throw new Error(error.message);

  const supabase = await createClient();
  await supabase.auth.signOut();
  await markAccountPlanRelease();
  revalidatePath('/my-move');
  return { deleted: true };
}

function missingIdentityTable(error: { code?: string; message?: string }): boolean {
  const message = error.message ?? '';
  return error.code === '42P01'
    || error.code === 'PGRST205'
    || (/consumer_identity_links|consumed_assertions/i.test(message) && /does not exist|schema cache/i.test(message));
}