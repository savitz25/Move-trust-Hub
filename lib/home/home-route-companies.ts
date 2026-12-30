import { prepareCompaniesForDirectoryClient } from '@/lib/directory/directory-client-payload';
import { isContainedPublicCompany } from '@/lib/verification/identity-hold';
import type { Company } from '@/types';

/**
 * Containment reads publicationState. The directory client payload drops that
 * field, so the public gate has to run before the payload is prepared.
 */
export function companiesForHomeRoute(companies: Company[]): Company[] {
  return prepareCompaniesForDirectoryClient(companies.filter(isContainedPublicCompany));
}
