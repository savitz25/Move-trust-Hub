import { applyShopperBrand } from '@/lib/companies/shopper-brand';
import { omitUnsourcedSeedFields } from '@/lib/companies/omit-unsourced-seed';
import { normalizeCompanyForDisplay } from '@/lib/directory/normalize-company';
import type { StoredThirdPartyKey } from '@/lib/verification/stored-third-party-fields';
import type { Company } from '@/types';

/**
 * Explicit directory DTO — do not spread full Company (avoids multi‑MB RSC hydration).
 * Keeps filter/sort/badge/search fields only. No stored Google or BBB key is sent.
 */
export function prepareCompaniesForDirectoryClient(companies: Company[]): Company[] {
  if (!Array.isArray(companies)) return [];

  return companies
    .map((raw): Company | null => {
      try {
        const c = omitUnsourcedSeedFields(applyShopperBrand(normalizeCompanyForDisplay(raw)));
        return {
          id: c.id,
          slug: c.slug,
          name: c.name,
          shortDescription: c.shortDescription,
          description: '',
          foundedYear: c.foundedYear,
          headquarters: c.headquarters,
          website: '',
          usdotNumber: c.usdotNumber,
          mcNumber: c.mcNumber,
          identifierIntegrity: c.identifierIntegrity,
          fmcsaSafetyRating: c.fmcsaSafetyRating,
          fmcsaComplaints: c.fmcsaComplaints,
          fmcsaComplaintsRecorded: c.fmcsaComplaintsRecorded === true,
          complaintEvidence: c.complaintEvidence ?? null,
          // Stored shipment counts are estimates (power units x 50, at least 1,000), not
          // FMCSA data. Nothing in the browser uses them, so they are not sent.
          fmcsaShipments: null,
          fmcsaLastChecked: c.fmcsaLastChecked ?? null,
          authorityActive: c.authorityActive,
          outOfService: c.outOfService,
          usdotStatus: c.usdotStatus,
          householdGoodsCargoListed: c.householdGoodsCargoListed ?? null,
          saferHhgAuditCategory: c.saferHhgAuditCategory ?? null,
          saferHhgAuditOutOfService: c.saferHhgAuditOutOfService === true,
          saferHhgAuditLookedUpAt: c.saferHhgAuditLookedUpAt ?? null,
          entityType: c.entityType ?? null,
          /** Required for Local Mover vs Carrier type badges on directory cards */
          serviceScope: c.serviceScope ?? null,
          /**
           * Local/state coverage for directory geo filters.
           * Keep a high cap so multi-county nationals still match county pages
           * (e.g. Florida markets assign ~60+ counties on some carriers).
           */
          coverageCounties: Array.isArray(c.coverageCounties)
            ? c.coverageCounties.slice(0, 200)
            : [],
          powerUnits: c.powerUnits,
          reputationScore: 0,
          yearsInBusiness: c.yearsInBusiness,
          avgPricePerMove: c.avgPricePerMove,
          priceRange: c.priceRange,
          coverage: c.coverage,
          ...(c.coverageListed === false ? { coverageListed: false } : {}),
          services: c.services,
          specialties: (c.specialties ?? []).slice(0, 3),
          isVerified: c.isVerified,
          ...(c.catalogListingOnly === true ? { catalogListingOnly: true } : {}),
          lastUpdated: c.lastUpdated,
        } satisfies Omit<Company, StoredThirdPartyKey> as Company;
      } catch {
        return null;
      }
    })
    .filter((row): row is Company => row !== null);
}
