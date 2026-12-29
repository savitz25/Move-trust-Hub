import {
  fetchFmcsaCarrierSnapshot,
  lookupCarrierByDot,
  snapshotFromResolvedCarrier,
} from '@/lib/fmcsa/refresh/fetch-carrier-core';
import { searchFmcsaCarrierByName } from '@/lib/fmcsa/refresh/name-search';
import { parseHeadquarters } from '@/lib/fmcsa/refresh/parse-headquarters';
import type { FmcsaCarrierSnapshot, RefreshFailureKind } from '@/lib/fmcsa/refresh/types';

export type FmcsaLookupMethod = 'dot' | 'name_search' | 'skipped_existing';

export type FmcsaNameMatchMeta = {
  query: string;
  matchedLegalName: string;
  matchedDbaName?: string;
  matchedDot: string;
  confidence: number;
  score: number;
  runnerUpScore: number | null;
  directoryCity?: string | null;
  directoryState?: string | null;
};

export type FmcsaCompanyFetchResult = {
  snapshot: FmcsaCarrierSnapshot | null;
  lookupMethod: FmcsaLookupMethod;
  /** A similar name found while a USDOT is inactive or missing. A lead for review, never an identity. */
  nameMatch?: FmcsaNameMatchMeta;
  skippedReason?: string;
  error?: string;
  /** Set when snapshot is null. */
  failureKind?: RefreshFailureKind;
};

type CompanyLookupParams = {
  usdot: string;
  mcNumber?: string | null;
  companyName: string;
  headquarters?: string | null;
  /** No effect. Operator scripts still pass these; batchMode used to allow deletion. */
  batchMode?: boolean;
  fmcsaLastChecked?: string | null;
  fmcsaRaw?: Record<string, unknown> | null;
  /** Aborts DOT lookup, name search, and enrich calls when the run deadline is near. */
  signal?: AbortSignal;
};

/** Inactive or unknown USDOT: hold for review, with a possible name match to help the reviewer. */
async function reviewHoldResult(
  params: CompanyLookupParams,
  failureKind: 'inactive_usdot' | 'usdot_not_found',
  detail: string
): Promise<FmcsaCompanyFetchResult> {
  const { city, state } = parseHeadquarters(params.headquarters);
  const match = await searchFmcsaCarrierByName({
    companyName: params.companyName,
    city,
    state,
    mcNumber: params.mcNumber,
    signal: params.signal,
  });
  const held: FmcsaCompanyFetchResult = {
    snapshot: null,
    lookupMethod: 'dot',
    failureKind,
    error: `${detail}. Kept and held for review`,
  };
  if (!match) return held;
  return {
    ...held,
    error: `${held.error}. Similar name on file: ${match.candidate.legalName}, USDOT ${match.candidate.dotNumber} (not applied)`,
    nameMatch: {
      query: match.query,
      matchedLegalName: match.candidate.legalName,
      matchedDbaName: match.candidate.dbaName,
      matchedDot: match.candidate.dotNumber,
      confidence: match.confidence,
      score: match.score,
      runnerUpScore: match.runnerUpScore,
      directoryCity: city,
      directoryState: state,
    },
  };
}

/**
 * Fetch FMCSA data for a directory company by its own USDOT only.
 * A name search never supplies the record, and no result asks the caller to delete a company.
 */
export async function fetchFmcsaCarrierForCompany(
  params: CompanyLookupParams
): Promise<FmcsaCompanyFetchResult> {
  const dot = params.usdot.replace(/\D/g, '');
  if (!dot) {
    return { snapshot: null, lookupMethod: 'dot', failureKind: 'missing_usdot', error: 'missing USDOT' };
  }

  const webKey = process.env.FMCSA_WEB_KEY?.trim();
  if (webKey) {
    const lookup = await lookupCarrierByDot(dot, webKey, params.signal);
    if (lookup.kind === 'inactive') {
      return reviewHoldResult(params, 'inactive_usdot', `FMCSA reports USDOT ${dot} is inactive`);
    }
    if (lookup.kind === 'not_found') {
      return reviewHoldResult(params, 'usdot_not_found', `FMCSA returned no carrier for USDOT ${dot}`);
    }
    if (lookup.carrier) {
      const snapshot = await snapshotFromResolvedCarrier({
        carrier: lookup.carrier,
        dot,
        mcNumber:
          params.mcNumber?.replace(/\D/g, '') ||
          String(lookup.carrier.docketNumber ?? '').replace(/\D/g, '') ||
          undefined,
        webKey,
        signal: params.signal,
      });
      if (snapshot?.legalName) return { snapshot, lookupMethod: 'dot' };
    }
  }

  // The source did not answer. Retry with backoff, then leave everything stored as it is.
  const snapshot = await fetchFmcsaCarrierSnapshot(dot, params.mcNumber, params.signal);
  if (snapshot?.legalName) return { snapshot, lookupMethod: 'dot' };
  return {
    snapshot: null,
    lookupMethod: 'dot',
    failureKind: 'source_error',
    error: `FMCSA did not return a usable answer for USDOT ${dot}. Stored data was kept`,
  };
}
