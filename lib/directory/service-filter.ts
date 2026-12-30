/**
 * Services Offered filter chips ↔ company type badges (shown under the name).
 *
 * Type chips (Carrier, Broker, Local / Intrastate, Carrier + Broker) match the same
 * resolution used by CompanyTypeBadges — not the optional service tags at the
 * bottom of cards (Full Service, Storage, etc.). The Carrier chip matches a carrier role on file,
 * whether or not interstate authority is confirmed. The badge says which.
 */

import {
  resolveCompanyTypeBadgesFromCompany,
  type CompanyTypeBadgeId,
} from '@/lib/companies/type-badges';
import type { Company, ServiceType } from '@/types';
import { hasSourceBackedAutoTransportEvidence } from '@/lib/directory/auto-transport-evidence';

/** Service filter chips that map 1:1 to top-of-card type badges. */
const TYPE_SERVICE_TO_BADGE_ID: Partial<Record<ServiceType, CompanyTypeBadgeId>> = {
  'Local Mover': 'local-mover',
  Carrier: 'carrier',
  Broker: 'broker',
  'Carrier / Broker': 'carrier-broker',
};

export type ServiceFilterCompany = Pick<
  Company,
  'services' | 'entityType' | 'serviceScope' | 'usdotNumber' | 'mcNumber'
> & {
  fmcsaRaw?: Record<string, unknown> | null;
  isLocalOnly?: boolean;
};

/**
 * Whether a company matches a single Services Offered filter chip.
 * Shared by client filterCompanies and server directory API.
 */
export function companyMatchesServiceFilter(
  company: ServiceFilterCompany,
  service: ServiceType
): boolean {
  const badgeId = TYPE_SERVICE_TO_BADGE_ID[service];
  if (badgeId) {
    return resolveCompanyTypeBadgesFromCompany(company).some((b) => b.id === badgeId);
  }

  if (service === 'Auto Transport') {
    return hasSourceBackedAutoTransportEvidence(company);
  }

  // Remaining legacy service filters use the curated services array.
  const services = Array.isArray(company.services) ? company.services : [];
  return services.includes(service);
}
