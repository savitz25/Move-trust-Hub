import type { Company } from '@/types';

/**
 * Reviewed interstate van-line networks for the shortlist's National section.
 * Identity is the reviewed USDOT. A matching name or slug never admits a
 * company whose USDOT is missing or different. No agent relationship is
 * documented here. Bekins and Graebel were previously admitted by name and
 * slug, and neither has a verified USDOT on this list.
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

/**
 * Names this file used to accept without a reviewed USDOT.
 * They stay off the National section until a USDOT or a separate agent
 * record is reviewed.
 */
export const NATIONAL_CARRIERS_WITHOUT_VERIFIED_USDOT = [
  {
    slug: 'bekins-van-lines',
    name: 'Bekins Van Lines',
    note: 'Seed USDOT is empty. The seed comment says historical MC-52793 is inactive and Mayflower USDOT 125563 must not be reused.',
  },
  {
    slug: 'graebel-van-lines',
    name: 'Graebel Van Lines',
    note: 'Seed USDOT is empty. The seed comment says this is an agent network and Mayflower USDOT 125563 must not be stamped as Graebel authority.',
  },
] as const;

function normalizeUsdot(value: string | null | undefined): string {
  return String(value ?? '').replace(/\D/g, '').replace(/^0+/, '');
}

export function isReviewedNationalVanLine(
  company: Pick<Company, 'name' | 'slug' | 'usdotNumber'>
): boolean {
  const dot = normalizeUsdot(company.usdotNumber);
  if (!dot) return false;
  return REVIEWED_USDOTS.has(dot);
}
