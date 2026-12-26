/**
 * Quote Check role from a directory profile the USDOT/MC already matched.
 * Uses the same type badges the directory shows. Not a safety score.
 */

import { resolveCompanyTypeBadgesFromCompany } from '@/lib/companies/type-badges';
import type { Company } from '@/types';

export type QuoteCheckDirectoryRole = 'broker' | 'carrier' | 'both';

export function quoteCheckRoleFromCompany(
  company: Pick<Company, 'serviceScope' | 'entityType' | 'services' | 'usdotNumber' | 'mcNumber'> & {
    fmcsaRaw?: Record<string, unknown> | null;
  }
): QuoteCheckDirectoryRole | null {
  const ids = new Set(resolveCompanyTypeBadgesFromCompany(company).map((badge) => badge.id));
  const broker = ids.has('broker') || ids.has('auto-broker');
  const carrier = ids.has('carrier') || ids.has('auto-carrier');
  const mixed = ids.has('carrier-broker') || ids.has('auto-carrier-broker') || (broker && carrier);
  if (mixed) return 'both';
  if (broker) return 'broker';
  if (carrier) return 'carrier';
  return null;
}
