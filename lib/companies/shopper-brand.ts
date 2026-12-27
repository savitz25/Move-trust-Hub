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

/** Display name and canonical slug. Does not replace the FMCSA legal name. */
export function applyShopperBrand<T extends Pick<Company, 'name' | 'slug' | 'usdotNumber'>>(
  company: T
): T {
  const brand = shopperBrandFor(company);
  if (!brand) return company;
  return { ...company, name: brand.name, slug: brand.slug };
}
