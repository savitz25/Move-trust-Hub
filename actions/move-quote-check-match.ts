'use server';

import { findCompanyByCarrierNumber } from '@/lib/verify-dot/directory-lookup';
import { parseCarrierNumber } from '@/lib/verify-dot/schema';
import type { QuoteCheckDirectoryRole } from '@/lib/move-quote-check/directory-role';

export type QuoteCheckDirectoryMatch = {
  matched: boolean;
  slug?: string;
  name?: string;
  usdot?: string;
  profileHref?: string;
  verifyDotHref?: string;
  /** Role on the matched directory profile. Null when there is no match or no role. */
  directoryRole?: QuoteCheckDirectoryRole | null;
  note: string;
};

/**
 * High-confidence directory match by USDOT, then MC.
 * The matched profile's FMCSA role is returned so Quote Check can use it.
 */
export async function matchQuoteCheckDirectory(input: {
  usdot?: string;
  mcNumber?: string;
  companyName?: string;
}): Promise<QuoteCheckDirectoryMatch> {
  const name = input.companyName?.trim() || undefined;
  const dotDigits = (input.usdot ?? '').replace(/\D/g, '');
  const mcDigits = (input.mcNumber ?? '').replace(/\D/g, '');

  if (!dotDigits && !mcDigits) {
    return {
      matched: false,
      directoryRole: null,
      note: 'Add a USDOT on the questionnaire to search the Move Trust Hub directory.',
    };
  }

  const dotHit = dotDigits.length >= 5 ? await lookupCarrier('DOT', dotDigits, name) : null;
  if (dotHit?.matched) return dotHit;
  const mcHit = mcDigits.length >= 3 ? await lookupCarrier('MC', mcDigits, name) : null;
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
  digits: string,
  companyName?: string
): Promise<QuoteCheckDirectoryMatch | null> {
  const parsed = parseCarrierNumber(kind === 'MC' ? `MC ${digits}` : digits);
  if (!parsed || parsed.type !== kind) return null;
  const verifyDotHref = `/verify-dot?q=${encodeURIComponent(parsed.value)}`;
  try {
    const hit = await findCompanyByCarrierNumber(parsed, companyName);
    if (hit.slug && hit.name) {
      const roleNote =
        hit.directoryRole === 'broker'
          ? ' FMCSA lists this company as a broker.'
          : hit.directoryRole === 'both'
            ? ' This company holds both carrier and broker authority.'
            : hit.directoryRole === 'carrier'
              ? ' FMCSA lists this company as a carrier.'
              : '';
      return {
        matched: true,
        slug: hit.slug,
        name: hit.name,
        usdot: kind === 'DOT' ? parsed.value : undefined,
        profileHref: `/companies/${hit.slug}`,
        verifyDotHref,
        directoryRole: hit.directoryRole ?? null,
        note: `Directory profile matched on ${kind === 'DOT' ? 'USDOT' : 'MC'} ${parsed.value}. Confirm the legal name matches your estimate.${roleNote}`,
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
    note: 'Not matched in the Move Trust Hub directory yet — still verify this number on FMCSA-oriented tools.',
  };
}
