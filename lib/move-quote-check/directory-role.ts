/**
 * Quote Check role from a directory profile the USDOT/MC already matched.
 * Role comes from the shared FMCSA regulatory-evidence resolver. Not a safety score.
 */

import { resolveRegulatoryEvidenceFromCompany } from '@/lib/fmcsa/regulatory-evidence';
import type { ResearchRole } from '@/lib/company/research-profile';
import type { Company } from '@/types';

export type QuoteCheckDirectoryRole = 'broker' | 'carrier' | 'both';

function mapResearchRole(role: ResearchRole): QuoteCheckDirectoryRole | null {
  if (role === 'Broker') return 'broker';
  if (role === 'Carrier') return 'carrier';
  if (role === 'Carrier / Broker') return 'both';
  return null;
}

export function quoteCheckRoleFromCompany(
  company: Pick<Company, 'serviceScope' | 'entityType' | 'services' | 'usdotNumber' | 'mcNumber'> & {
    fmcsaRaw?: Record<string, unknown> | null;
    id?: string | null;
    authorityActive?: boolean | null;
    outOfService?: boolean | null;
  }
): QuoteCheckDirectoryRole | null {
  return mapResearchRole(resolveRegulatoryEvidenceFromCompany(company).role);
}
