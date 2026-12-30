'use server';

import { assertAdminSession } from '@/lib/admin/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/config';

export type RefreshVerificationResult = {
  success: boolean;
  error?: string;
};

/**
 * Admin verification refresh no longer fetches or writes Yelp, Trustpilot,
 * BBB, or Google. Stored rows are left as they are.
 */
export async function refreshCompanyVerificationData(
  companyId: string
): Promise<RefreshVerificationResult> {
  try {
    await assertAdminSession();
  } catch {
    return { success: false, error: 'Unauthorized' };
  }

  if (!isSupabaseAdminConfigured()) {
    return { success: false, error: 'Database not configured' };
  }

  const admin = createAdminClient();
  const { data: company, error: fetchError } = await admin
    .from('companies')
    .select('id')
    .eq('id', companyId)
    .maybeSingle();

  if (fetchError || !company) {
    return { success: false, error: 'Company not found' };
  }

  return { success: true };
}
