import 'server-only';
import { unstable_cache } from 'next/cache';
import { floridaDate } from '@/lib/credentials/credential-currency';
import { createAdminClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/config';
import {
  readFloridaRegistrationCounts,
  type FloridaRegistrationCounts,
} from './florida-registration-counts';

const TIMEOUT_MS = 6_000;

/**
 * Null when the rows cannot be read. A failure is never cached and never shown as zero.
 * The Florida date is in the key, so a term that ends today leaves "current" tomorrow.
 */
export async function getFloridaRegistrationCounts(): Promise<FloridaRegistrationCounts | null> {
  if (!isSupabaseAdminConfigured()) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      unstable_cache(
        () => readFloridaRegistrationCounts(createAdminClient() as never),
        ['florida-registration-counts-v1', floridaDate(new Date())],
        { revalidate: 1_800, tags: ['florida-fdacs-list'] },
      )(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), TIMEOUT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
