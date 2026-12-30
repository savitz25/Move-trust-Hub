import type { Company } from '@/types';

import { normalizedBusinessName, reviewedSaferSnapshots } from '@/lib/fmcsa/reviewed-safer-snapshots';

/**
 * Reviewed interstate van-line networks for the shortlist's National section.
 *
 * Identity is the reviewed USDOT and the business's own name (001F). A USDOT alone never admits
 * a listing: agents and unrelated rows carry a van line's number (A.C. White and an
 * "Unknown Movers" row on Atlas's 125550, Secure Moving & Storage on Wheaton's 70719). The
 * listing name must be one of the names below, or the reviewed SAFER snapshot's legal name or
 * DBA for that USDOT. No agent relationship is documented here, so no agent is admitted.
 */
const REVIEWED_VAN_LINES: Record<string, readonly string[]> = {
  '76235': ['Allied Van Lines', 'Allied'],
  '77949': ['United Van Lines', 'United'],
  '70851': ['North American Van Lines', 'northAmerican Van Lines', 'North American'],
  '125563': ['Mayflower Transit', 'Mayflower', 'Aero Mayflower Transit Company'],
  '125550': ['Atlas Van Lines', 'Atlas'],
  '70719': ['Wheaton World Wide Moving', 'Wheaton Van Lines', 'Wheaton'],
  '49922': ['Arpin Van Lines', 'Arpin'],
  '76628': ['National Van Lines'],
  '72029': ['Stevens Worldwide Van Lines', 'Stevens Van Lines'],
};

let namesByUsdot: Map<string, Set<string>> | null = null;

function reviewedNames(dot: string): Set<string> | undefined {
  if (!namesByUsdot) {
    namesByUsdot = new Map();
    for (const [usdot, names] of Object.entries(REVIEWED_VAN_LINES)) {
      const snapshot = reviewedSaferSnapshots.find((row) => normalizeUsdot(row.usdot) === usdot);
      const all = [...names, snapshot?.legalName, snapshot?.dbaName].map(normalizedBusinessName).filter(Boolean);
      namesByUsdot.set(usdot, new Set(all));
    }
  }
  return namesByUsdot.get(dot);
}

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
  const names = reviewedNames(dot);
  return Boolean(names?.has(normalizedBusinessName(company.name)));
}
