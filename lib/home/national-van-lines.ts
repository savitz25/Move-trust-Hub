import type { Company } from '@/types';

/**
 * Reviewed interstate van-line networks for the shortlist's National section.
 * This is a list of known nationwide agent networks, not a ranking and not
 * "coverage says All 50 States." Local agents with similar names stay out
 * unless the USDOT or the exact public name is on this list.
 */
const REVIEWED_USDOTS = new Set([
  '76235', // Allied Van Lines
  '77949', // United Van Lines
  '70851', // North American Van Lines
  '125563', // Mayflower / Aero Mayflower Transit Company
  '125550', // Atlas Van Lines
  '70719', // Wheaton World Wide Moving
  '49922', // Arpin Van Lines
  '76628', // National Van Lines
  '72029', // Stevens Worldwide Van Lines
]);

const REVIEWED_SLUGS = new Set([
  'allied-van-lines',
  'united-van-lines',
  'north-american-van-lines',
  'north-american-moving-storage',
  'mayflower-transit',
  'aero-mayflower-transit-company',
  'atlas-van-lines',
  'bekins-van-lines',
  'wheaton-world-wide',
  'arpin-van-lines',
  'national-van-lines',
  'stevens-worldwide',
  'graebel-van-lines',
]);

const REVIEWED_NAMES = new Set([
  'allied van lines',
  'united van lines',
  'north american van lines',
  'north american moving and storage',
  'mayflower',
  'mayflower transit',
  'aero mayflower transit company',
  'atlas van lines',
  'bekins van lines',
  'wheaton world wide moving',
  'wheaton van lines',
  'arpin van lines',
  'national van lines',
  'stevens worldwide van lines',
  'graebel van lines',
]);

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isReviewedNationalVanLine(
  company: Pick<Company, 'name' | 'slug' | 'usdotNumber'>
): boolean {
  const dot = String(company.usdotNumber ?? '').replace(/\D/g, '').replace(/^0+/, '');
  if (dot && REVIEWED_USDOTS.has(dot)) return true;
  const slug = (company.slug || '').trim().toLowerCase();
  if (slug && REVIEWED_SLUGS.has(slug)) return true;
  const name = normalizeName(company.name || '');
  return Boolean(name) && REVIEWED_NAMES.has(name);
}
