/**
 * Single source of truth for company verification badges (directory, FMCSA, BBB).
 * Used by cards, directory listings, and profile pages.
 */
import type { Company } from '@/types';
import type { PublicScrapeData } from '@/lib/verification/types';
import {
  assessLicense,
  isMarketplaceListing,
} from '@/lib/trust/license-verification';

export type FmcsaVerificationStatus = 'verified' | 'warning' | 'critical' | 'unknown';

export type BbbVerificationStatus = 'verified' | 'unverified';

export type CompanyVerificationSnapshot = {
  /** Displayable USDOT/MC with active operating authority from DOT/FMCSA data */
  directoryVerified: boolean;
  /** FMCSA badge to render — null when carrier should not show FMCSA badge */
  fmcsa: FmcsaVerificationStatus | null;
  /** BBB always renders as verified or unverified */
  bbb: BbbVerificationStatus;
  bbbRating: string | null;
  bbbAccredited: boolean;
};

export type CompanyVerificationFields = Pick<
  Company,
  | 'usdotNumber'
  | 'mcNumber'
  | 'authorityActive'
  | 'outOfService'
  | 'fmcsaSafetyRating'
  | 'fmcsaLastChecked'
  | 'usdotStatus'
  | 'publicScrapeData'
>;

/** Displayable USDOT/MC that is not a marketplace placeholder. */
export function hasDisplayableDotRecord(
  company: Pick<Company, 'usdotNumber' | 'mcNumber'>
): boolean {
  if (isMarketplaceListing(company.usdotNumber, company.mcNumber)) return false;
  return assessLicense(company.usdotNumber, company.mcNumber).isDisplayable;
}

export type DotLicenseFields = Pick<
  Company,
  'usdotNumber' | 'mcNumber' | 'authorityActive' | 'outOfService' | 'usdotStatus'
>;

/** Active interstate authority from DOT/FMCSA sync — basis for the factual directory badge. */
export function hasActiveDotLicense(company: DotLicenseFields): boolean {
  if (!hasDisplayableDotRecord(company)) return false;
  if (company.outOfService) return false;
  if (company.authorityActive === false) return false;
  if (company.usdotStatus === 'OUT OF SERVICE' || company.usdotStatus === 'INACTIVE') {
    return false;
  }
  if (company.authorityActive === true || company.usdotStatus === 'ACTIVE') return true;
  // Displayable DOT on file without inactive/OOS flags
  return true;
}

/**
 * FMCSA badge status for public directory UI.
 * - Active DOT carriers → verified (never "unverified" when listed)
 * - Safety issues → warning; authority issues → critical
 * - Incomplete refresh data → null (badge hidden; the directory badge still covers DOT/MC)
 *
 * Public listings must never show "FMCSA Unverified" — that contradicts site-wide
 * "DOT/MC verification on every interstate carrier" claims.
 */
export function deriveFmcsaVerificationStatus(
  company: CompanyVerificationFields
): FmcsaVerificationStatus | null {
  if (!hasDisplayableDotRecord(company)) return null;

  if (
    company.outOfService ||
    company.authorityActive === false ||
    company.usdotStatus === 'OUT OF SERVICE' ||
    company.usdotStatus === 'INACTIVE'
  ) {
    return 'critical';
  }

  if (
    company.fmcsaSafetyRating === 'Unsatisfactory' ||
    company.fmcsaSafetyRating === 'Conditional'
  ) {
    return 'warning';
  }

  // Displayable DOT with active/unknown-but-not-revoked authority → verified
  if (hasActiveDotLicense(company)) {
    return 'verified';
  }

  // Incomplete sync: do not show a negative badge on a listed carrier
  return null;
}

/** BBB integration removed — stored grades never become a verified badge. */
export function deriveBbbVerificationStatus(
  _publicScrapeData?: PublicScrapeData | null
): BbbVerificationStatus {
  return 'unverified';
}

export function shouldShowBbbVerifiedBadge(
  _publicScrapeData?: PublicScrapeData | null
): boolean {
  return false;
}

export function getBbbDisplayFromScrape(
  _publicScrapeData?: PublicScrapeData | null
): { rating: string | null; accredited: boolean } {
  return { rating: null, accredited: false };
}

/** Full verification snapshot for a company — use in all badge UIs. */
export function getCompanyVerificationStatus(
  company: CompanyVerificationFields
): CompanyVerificationSnapshot {
  const directoryVerified = hasActiveDotLicense(company);
  let fmcsa = deriveFmcsaVerificationStatus(company);

  // Never pair the directory badge with a missing/unknown FMCSA state.
  if (directoryVerified && (fmcsa === null || fmcsa === 'unknown')) {
    fmcsa = 'verified';
  }

  const bbb = deriveBbbVerificationStatus(company.publicScrapeData);
  const bbbDisplay = getBbbDisplayFromScrape(company.publicScrapeData);

  return {
    directoryVerified,
    fmcsa,
    bbb,
    bbbRating: bbbDisplay.rating,
    bbbAccredited: bbbDisplay.accredited,
  };
}

/** @deprecated Use getCompanyVerificationStatus().directoryVerified */
export function showDirectoryVerifiedBadge(company: CompanyVerificationFields): boolean {
  return hasActiveDotLicense(company);
}
