import 'server-only';

import { cookies } from 'next/headers';
import { ACCOUNT_PLAN_RELEASE_COOKIE } from '@/lib/save-my-move/account-plan-release-cookie';

/** Tell every open tab to drop an account plan. The cookie holds no account id. */
export async function markAccountPlanRelease(): Promise<void> {
  try {
    const cookieStore = await cookies();
    cookieStore.set(ACCOUNT_PLAN_RELEASE_COOKIE, '1', {
      path: '/',
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 120,
    });
  } catch {
    // cookies() is unavailable outside a request.
  }
}
