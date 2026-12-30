import type { Company } from '@/types';

/**
 * Names and URLs shoppers actually search. The FMCSA legal name stays on the
 * record. The canonical URL is the brand, and the legal-name slug redirects
 * here instead of the other way around.
 */
export type ShopperBrand = {
  usdot: string;
  slug: string;
  name: string;
  aliases: readonly string[];
  /**
   * Former directory title. Shown next to the brand. It does not replace the
   * FMCSA legal entity on the census record.
   */
  alsoKnownAs?: string;
};

export const SHOPPER_BRANDS: readonly ShopperBrand[] = [
  {
    usdot: '70851',
    slug: 'north-american-van-lines',
    name: 'North American Van Lines',
    aliases: ['north-american-moving-storage', 'directory-north-american-van-lines', 'north-american'],
  },
  {
    usdot: '125563',
    slug: 'mayflower-transit',
    name: 'Mayflower',
    alsoKnownAs: 'Aero Mayflower Transit Company',
    aliases: ['aero-mayflower-transit-company', 'mayflower', 'directory-mayflower-transit'],
  },
];

function usdotKey(value: string | null | undefined): string {
  return String(value ?? '').replace(/\D/g, '').replace(/^0+/, '');
}

export function shopperBrandFor(
  company: { usdotNumber?: string | null; slug?: string | null }
): ShopperBrand | null {
  const dot = usdotKey(company.usdotNumber);
  const slug = (company.slug || '').trim().toLowerCase();
  return (
    SHOPPER_BRANDS.find(
      (brand) =>
        (dot && brand.usdot === dot) || slug === brand.slug || brand.aliases.includes(slug)
    ) ?? null
  );
}

/** A requested profile slug, not a USDOT. Aliases count. */
export function shopperBrandForRequestedSlug(slug: string | null | undefined): ShopperBrand | null {
  const key = (slug ?? '').trim().toLowerCase();
  if (!key) return null;
  return SHOPPER_BRANDS.find((brand) => brand.slug === key || brand.aliases.includes(key)) ?? null;
}

export function companyMatchesShopperBrandUsdot(
  company: { usdotNumber?: string | null },
  brand: ShopperBrand
): boolean {
  return usdotKey(company.usdotNumber) === brand.usdot;
}

/**
 * Direct slug lookup wins. A brand slug or alias with no row loads `dot-<usdot>`
 * and is kept only when that row's USDOT is the brand's USDOT.
 */
export async function resolveDirectOrShopperBrand<T extends { usdotNumber?: string | null }>(
  requestedSlug: string,
  load: (slug: string) => Promise<T | null | undefined>
): Promise<T | null | undefined> {
  const requested = requestedSlug.trim();
  if (!requested) return undefined;
  const direct = await load(requested);
  if (direct) return direct;
  const brand = shopperBrandForRequestedSlug(requested);
  if (!brand) return undefined;
  const stored = await load(`dot-${brand.usdot}`);
  if (!stored || !companyMatchesShopperBrandUsdot(stored, brand)) return undefined;
  return stored;
}

/** Display name and canonical slug. Does not replace the FMCSA legal name. */
export function applyShopperBrand<T extends Pick<Company, 'name' | 'slug' | 'usdotNumber'>>(
  company: T
): T {
  const brand = shopperBrandFor(company);
  if (!brand) return company;
  return { ...company, name: brand.name, slug: brand.slug };
}
