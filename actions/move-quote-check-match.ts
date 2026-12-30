'use server';

import { findCompanyByCarrierNumber } from '@/lib/verify-dot/directory-lookup';
import { parseCarrierNumber } from '@/lib/verify-dot/schema';
import type { QuoteCheckDirectoryRole } from '@/lib/move-quote-check/directory-role';

const NO_VERIFIED_FMCSA_MATCH = 'No verified FMCSA match on file';

export type QuoteCheckDirectoryMatch = {
  matched: boolean;
  slug?: string;
  name?: string;
  usdot?: string;
  profileHref?: string;
  verifyDotHref?: string;
  /** Role on the matched directory profile. Null when there is no match or no role. */
  directoryRole?: QuoteCheckDirectoryRole | null;
  complaintsLast12m?: number | null;
  complaintsLast36m?: number | null;
  authorityStatus?: string;
  note: string;
};

/**
 * Exact USDOT, then exact MC. Company name is ignored.
 * A miss says exactly: No verified FMCSA match on file.
 */
export async function matchQuoteCheckDirectory(input: {
  usdot?: string;
  mcNumber?: string;
  /** Accepted so older callers still compile. Never used as a match key. */
  companyName?: string;
}): Promise<QuoteCheckDirectoryMatch> {
  const dotDigits = (input.usdot ?? '').replace(/\D/g, '');
  const mcDigits = (input.mcNumber ?? '').replace(/\D/g, '');

  if (!dotDigits && !mcDigits) {
    return {
      matched: false,
      directoryRole: null,
      note: 'Add a USDOT or MC to search the public FMCSA record. A company name alone is not a match.',
    };
  }

  const dotHit = dotDigits.length >= 5 ? await lookupCarrier('DOT', dotDigits) : null;
  if (dotHit?.matched) return dotHit;
  const mcHit = mcDigits.length >= 3 ? await lookupCarrier('MC', mcDigits) : null;
  if (mcHit?.matched) return mcHit;
  return (
    dotHit ??
    mcHit ?? {
      matched: false,
      directoryRole: null,
      note: 'Could not parse a USDOT or MC from the value entered. You can still research on Verify DOT.',
      verifyDotHref: '/verify-dot',
    }
  );
}

async function lookupCarrier(
  kind: 'DOT' | 'MC',
  digits: string
): Promise<QuoteCheckDirectoryMatch | null> {
  const parsed = parseCarrierNumber(kind === 'MC' ? `MC ${digits}` : digits);
  if (!parsed || parsed.type !== kind) return null;
  const verifyDotHref = `/verify-dot?q=${encodeURIComponent(parsed.display)}`;
  try {
    const hit = await findCompanyByCarrierNumber(parsed);
    if (hit.slug && hit.name) {
      const roleNote =
        hit.directoryRole === 'broker'
          ? ' FMCSA lists this company as a broker.'
          : hit.directoryRole === 'both'
            ? ' This company holds both carrier and broker authority.'
            : hit.directoryRole === 'carrier'
              ? ' FMCSA lists this company as a carrier.'
              : '';
      const authority = hit.authorityStatus ? ` Authority: ${hit.authorityStatus}.` : '';
      const complaints =
        typeof hit.complaintsLast12m === 'number'
          ? ` Complaints in the last 12 months: ${hit.complaintsLast12m}.`
          : ' FMCSA complaints: Not available.';
      return {
        matched: true,
        slug: hit.slug,
        name: hit.name,
        usdot: kind === 'DOT' ? parsed.value : hit.preview?.usdot,
        profileHref: `/companies/${hit.slug}`,
        verifyDotHref,
        directoryRole: hit.directoryRole ?? null,
        complaintsLast12m: hit.complaintsLast12m ?? null,
        complaintsLast36m: hit.complaintsLast36m ?? null,
        authorityStatus: hit.authorityStatus,
        note: `Directory profile matched on ${kind === 'DOT' ? 'USDOT' : 'MC'} ${parsed.value}. Confirm the legal name matches your estimate.${roleNote}${authority}${complaints}`,
      };
    }
  } catch {
    /* soft-fail */
  }
  return {
    matched: false,
    usdot: kind === 'DOT' ? parsed.value : undefined,
    verifyDotHref,
    directoryRole: null,
    note: NO_VERIFIED_FMCSA_MATCH,
  };
}
