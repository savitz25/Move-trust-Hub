import 'server-only';

import { isAdminSession } from '@/lib/admin/auth';

export type TrustedSubmitterReason = 'admin_session' | null;

/**
 * Trusted submitters may bypass daily suggestion limits and publish directly
 * for BOTH Interstate and Intrastate / Local onboarding.
 *
 * The only trust source is a verified admin session (`mth_admin_session` cookie).
 * A typed email never grants privileges.
 */
export async function isTrustedCompanySubmitter(): Promise<boolean> {
  return isAdminSession();
}

export async function resolveTrustedSubmitter(): Promise<{
  trusted: boolean;
  reason: TrustedSubmitterReason;
}> {
  if (await isAdminSession()) {
    return { trusted: true, reason: 'admin_session' };
  }
  return { trusted: false, reason: null };
}
