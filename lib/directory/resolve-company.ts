import 'server-only';

import { getCompanyBySlug } from '@/data/seed-companies';
import { seedDataEnabled } from '@/lib/companies/seed-data-mode';
import {
  companyProfilePath,
  predictCompanyProfileSlug,
  resolveCompanyFromList,
} from '@/lib/directory/slug-resolution';
import type { Company } from '@/types';

export {
  companyProfilePath,
  predictCompanyProfileSlug,
  resolveCompanyFromList,
} from '@/lib/directory/slug-resolution';

export async function resolveCompanyBySlug(
  slugOrAlias: string,
  companies: Company[]
): Promise<Company | undefined> {
  const fromList = resolveCompanyFromList(companies, slugOrAlias);
  if (fromList) return fromList;
  // A slug missing from the live list is not found. A seed record never stands in for it,
  // except with seed data explicitly enabled (local development, tests).
  return seedDataEnabled() ? getCompanyBySlug(slugOrAlias) : undefined;
}