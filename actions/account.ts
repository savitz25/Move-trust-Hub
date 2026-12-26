'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireAuthenticatedUser } from '@/lib/save-my-move/auth';
import { markAccountPlanRelease } from '@/lib/save-my-move/account-plan-release.server';
import { ensureUserProfile } from '@/lib/save-my-move/ensure-user-profile';
import {
  deleteLinkedConsumerAccount,
  type LinkedDeletionAdmin,
} from '@/lib/save-my-move/linked-account-deletion';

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

  // Saved-row FKs on auth.users cascade. The specialist-identity FK does not:
  // consumer_identity_links.move_user_id is ON DELETE RESTRICT and must stay
  // that way. deleteLinkedConsumerAccount tombstones the link before deleteUser.
  await deleteLinkedConsumerAccount(admin as unknown as LinkedDeletionAdmin, user.id, new Date().toISOString());

  const supabase = await createClient();
  await supabase.auth.signOut();
  await markAccountPlanRelease();
  revalidatePath('/my-move');
  return { deleted: true };
}