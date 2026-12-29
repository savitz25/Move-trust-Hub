import { omitStoredThirdPartyFields } from '@/lib/verification/stored-third-party-fields';
import type { Company } from '@/types';

type NamedCompany = Pick<Company, 'name'> & { id?: string; slug?: string };

/** Public lists use name, then id or slug. This is not a quality rank. */
export function comparePublicCompaniesByName(a: NamedCompany, b: NamedCompany): number {
  const nameDiff = (a.name || '').localeCompare(b.name || '', 'en', { sensitivity: 'base' });
  if (nameDiff !== 0) return nameDiff;
  const aKey = a.id || a.slug || '';
  const bKey = b.id || b.slug || '';
  return aKey.localeCompare(bKey);
}

/**
 * Keep `reputationScore` on the Company shape for internal callers.
 * Public JSON and client props always send 0 instead of a real 0–100 score, and leave out
 * every stored Google and BBB key.
 */
export function stripPublicReputationScore<T extends { reputationScore?: number }>(company: T): T {
  return { ...omitStoredThirdPartyFields(company), reputationScore: 0 };
}
