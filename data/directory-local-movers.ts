import { seedCompanies } from '@/data/seed-companies';
import { assessLicense } from '@/lib/trust/license-verification';
import type { LocalMover } from '@/lib/local-movers/types';
import { isIdentityHeldUsdot } from '@/lib/verification/identity-hold';

/** Existing catalog IDs that already map to interstate directory profiles */
const EXISTING_DIRECTORY_CATALOG_IDS = new Set([
  'amerisafe-van-lines',
  'international-van-lines',
  'american-van-lines',
  'colonial-van-lines',
  'moving-apt',
]);

function mapServices(services: string[]): string[] {
  return services.map((s) => {
    if (s === 'Full Service') return 'Long Distance';
    if (s === 'Carrier') return 'Long Distance';
    return s;
  });
}

/**
 * Verified interstate directory companies as local-mover catalog entries.
 * Enables FMCSA-verified listings on metro counties nationwide.
 */
export const directoryLocalMovers: Record<string, LocalMover> = Object.fromEntries(
  seedCompanies
    .filter(
      (company) =>
        company.isVerified &&
        assessLicense(company.usdotNumber, company.mcNumber).isDisplayable &&
        !isIdentityHeldUsdot(company.usdotNumber)
    )
    .filter((company) => !EXISTING_DIRECTORY_CATALOG_IDS.has(company.slug))
    .map((company) => {
      const id = `directory-${company.slug}`;
      const city = company.headquarters.split(',')[0]?.trim() ?? company.headquarters;
      return [
        id,
        {
          id,
          name: company.name,
          profileSlug: company.slug,
          shortDescription: company.shortDescription,
          services: mapServices(company.services),
          specialties: company.specialties,
          usdotNumber: company.usdotNumber,
          mcNumber: company.mcNumber,
          fmcsaSafetyRating: company.fmcsaSafetyRating,
          city,
        } satisfies LocalMover,
      ];
    })
);

/** Directory ids in name order. Not a quality rank. */
export const directoryMoverIdsByReputation: string[] = seedCompanies
  .filter(
    (company) =>
      company.isVerified &&
      assessLicense(company.usdotNumber, company.mcNumber).isDisplayable &&
      !isIdentityHeldUsdot(company.usdotNumber)
  )
  .sort((a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug))
  .map((company) =>
    EXISTING_DIRECTORY_CATALOG_IDS.has(company.slug)
      ? company.slug
      : `directory-${company.slug}`
  );