'use server';

import { headers } from 'next/headers';
import { searchFmcsaCarriersByNameAndStateForVerify } from '@/lib/fmcsa/refresh/name-search';
import {
  parseCarrierNumber,
  verifyDotSchema,
  verifyNameStateSchema,
} from '@/lib/verify-dot/schema';
import { isValidUsStateCode } from '@/lib/verify-dot/us-states';
import { buildSaferLookupUrl, resolveCarrierPreview, type FmcsaPreview } from '@/lib/verify-dot/fmcsa';
import { findCompanyByCarrierNumber } from '@/lib/verify-dot/directory-lookup';
import { lookupFmcsaForSuggestion } from '@/lib/suggestions/fmcsa-lookup';
import { logDotVerification } from '@/lib/verify-dot/log';
import { describeAuthorityLoad, type StoredAuthorityRecord } from '@/lib/verify-dot/authority-load';
import { logger } from '@/lib/logging/logger';

export type VerifyDotNameCandidate = {
  dotNumber: string;
  mcNumber: string | null;
  legalName: string;
  dbaName: string | null;
  city: string | null;
  state: string | null;
  relevanceScore: number;
};

export type VerifyDotResult = {
  identifierIntegrity?: import("@/lib/fmcsa/association-integrity").AssociationIntegrity;
  submittedIdentifierUrl?: string;
  success: boolean;
  error?: string;
  saferUrl?: string;
  displayNumber?: string;
  numberType?: 'DOT' | 'MC';
  preview?: FmcsaPreview | null;
  directorySlug?: string;
  directoryName?: string;
  logged?: boolean;
  authorityLookup?: {
    status: 'live' | 'missing' | 'not_authorized';
    reason?: string;
  };
  storedAuthority?: StoredAuthorityRecord | null;
};

export type NameStateSearchResult = {
  success: boolean;
  error?: string;
  companyName?: string;
  state?: string;
  candidates?: VerifyDotNameCandidate[];
};

function clientIpFromHeaders(headerStore: Headers): string | null {
  return (
    headerStore.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    headerStore.get('x-real-ip') ||
    null
  );
}

function hasText(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

function fallbackAuthorityStatus(data: {
  authorityStatus?: string | null;
  fmcsaPreview?: (FmcsaPreview & {
    commonAuthorityStatus?: string | null;
    contractAuthorityStatus?: string | null;
    brokerAuthorityStatus?: string | null;
  }) | null;
  fmcsaRaw?: Record<string, unknown> | null;
}): string | undefined {
  const preview = data.fmcsaPreview;
  const raw = data.fmcsaRaw;
  const status = data.authorityStatus ?? preview?.authorityStatus;
  if (typeof status !== 'string' || !status.trim()) return undefined;

  const explicitCodes = [
    preview?.commonAuthorityStatus,
    preview?.contractAuthorityStatus,
    preview?.brokerAuthorityStatus,
    raw?.commonAuthorityStatus,
    raw?.contractAuthorityStatus,
    raw?.brokerAuthorityStatus,
  ].some(hasText);
  const supplemental = raw?._supplemental;
  const explicitRows =
    supplemental && typeof supplemental === 'object'
      ? Array.isArray((supplemental as { authority?: unknown }).authority) &&
        (supplemental as { authority: unknown[] }).authority.length > 0
      : false;
  const normalized = status.trim().toLowerCase();

  // fmcsaPreviewFromSnapshot derives these census labels when no OA fields exist.
  if (!explicitCodes && !explicitRows && /^(active|inactive|registered)$/i.test(normalized)) {
    return undefined;
  }

  // Labeled authority text is explicit even when the source did not expose raw codes.
  if (
    explicitCodes ||
    explicitRows ||
    /(?:common|contract|broker)\s*:/i.test(status) ||
    /not authorized|no authority|authorized|none/i.test(status)
  ) {
    return status.trim();
  }

  return undefined;
}

export async function searchCarriersByNameState(
  raw: unknown
): Promise<NameStateSearchResult> {
  const parsedInput = verifyNameStateSchema.safeParse(raw);
  if (!parsedInput.success) {
    return {
      success: false,
      error: 'Enter a company name and select a state.',
    };
  }

  if (!process.env.FMCSA_WEB_KEY?.trim()) {
    return {
      success: false,
      error: 'FMCSA lookup is temporarily unavailable. Try again later.',
    };
  }

  const { companyName, state } = parsedInput.data;
  if (!isValidUsStateCode(state)) {
    return { success: false, error: 'Select a valid US state.' };
  }

  const candidates = await searchFmcsaCarriersByNameAndStateForVerify({
    companyName,
    state,
  });

  if (!candidates.length) {
    return {
      success: false,
      error: `No FMCSA carriers found matching "${companyName}" in ${state}. Try a shorter name or verify by DOT/MC.`,
      companyName,
      state,
      candidates: [],
    };
  }

  logger.info('dot.name_state_search', {
    companyName,
    state,
    matchCount: candidates.length,
  });

  return {
    success: true,
    companyName,
    state,
    candidates,
  };
}

export async function verifyCarrierNumber(
  raw: unknown
): Promise<VerifyDotResult> {
  const parsedInput = verifyDotSchema.safeParse(raw);
  if (!parsedInput.success) {
    return {
      success: false,
      error: 'Enter a valid USDOT or MC number (3–8 digits).',
    };
  }

  const carrier = parseCarrierNumber(parsedInput.data.query);
  if (!carrier) {
    return {
      success: false,
      error:
        'Could not parse that number. Try formats like 1234567, DOT 1234567, or MC-123456.',
    };
  }

  const headerStore = await headers();
  const userIp = clientIpFromHeaders(headerStore);

  const { logged } = await logDotVerification({
    dotNumber: carrier.value,
    numberType: carrier.type,
    sourcePage: parsedInput.data.sourcePage ?? '/verify-dot',
    userIp,
  });

  let directory = await findCompanyByCarrierNumber(carrier);
  if (directory.preview?.identifierIntegrity && carrier.type==='MC') {
    const integrity=directory.preview.identifierIntegrity;
    return {success:true,displayNumber:carrier.display,numberType:carrier.type,preview:{legalName:directory.name,usdot:integrity.corroboratedUsdot??undefined,source:'directory',identifierIntegrity:integrity},directorySlug:directory.slug,directoryName:directory.name,identifierIntegrity:integrity,saferUrl:integrity.officialUrl??undefined,submittedIdentifierUrl:buildSaferLookupUrl(carrier),logged};
  }
  const { saferUrl, preview: basePreview, lookup } = await resolveCarrierPreview(
    carrier,
    directory.preview
  );
  let effectiveLookupReason = lookup.reason;

  let preview: FmcsaPreview | null = basePreview;
  const preservedOutOfService = basePreview?.outOfService;

  if (!directory.slug) {
    const fmcsa = await lookupFmcsaForSuggestion(parsedInput.data.query);
    if (fmcsa?.fmcsaPreview?.legalName) {
      const authorityStatus = fallbackAuthorityStatus(fmcsa);
      preview = {
        ...fmcsa.fmcsaPreview,
        authorityStatus,
        outOfService: fmcsa.fmcsaPreview.outOfService ?? preservedOutOfService,
      };
      if (authorityStatus) effectiveLookupReason = 'ok';
    } else if (fmcsa?.legalName) {
      const authorityStatus = fallbackAuthorityStatus(fmcsa);
      preview = {
        legalName: fmcsa.legalName,
        dbaName: fmcsa.dbaName ?? undefined,
        physicalAddress: fmcsa.headquarters ?? undefined,
        phone: fmcsa.phone ?? undefined,
        usdot: fmcsa.usdot ?? (carrier.type === 'DOT' ? carrier.value : undefined),
        mcNumber: fmcsa.mcNumber ?? (carrier.type === 'MC' ? carrier.value : undefined),
        authorityStatus,
        allowedToOperate: fmcsa.allowedToOperate ?? undefined,
        safetyRating: fmcsa.safetyRating ?? undefined,
        outOfService: preservedOutOfService,
        source: 'fmcsa_api',
      };
      if (authorityStatus) effectiveLookupReason = 'ok';
    } else if (!preview?.legalName && basePreview?.legalName) {
      preview = basePreview;
    }

    const legalNameHint = preview?.legalName ?? fmcsa?.legalName ?? undefined;
    if (legalNameHint) {
      directory = await findCompanyByCarrierNumber(carrier, legalNameHint);
    }

    if (!directory.slug && fmcsa?.usdot && carrier.type === 'MC') {
      const dotCarrier = parseCarrierNumber(fmcsa.usdot);
      if (dotCarrier) {
        directory = await findCompanyByCarrierNumber(dotCarrier, legalNameHint);
      }
    }
  }

  const integrity=directory.preview?.identifierIntegrity;
  if(integrity && preview) preview={...preview,mcNumber:undefined,identifierIntegrity:integrity};
  if (directory.preview && preview && !integrity) {
    const liveEvidence =
      effectiveLookupReason === 'ok' || effectiveLookupReason === 'no_authority_fields';
    preview = {
      ...preview,
      legalName: directory.preview.legalName ?? preview.legalName,
      dbaName: directory.preview.dbaName ?? preview.dbaName,
      usdot: directory.preview.usdot ?? preview.usdot,
      mcNumber: directory.preview.mcNumber ?? preview.mcNumber,
      entityType: directory.preview.entityType ?? preview.entityType,
      authorityStatus: liveEvidence ? preview.authorityStatus : undefined,
      commonAuthorityStatus: liveEvidence ? preview.commonAuthorityStatus : undefined,
      contractAuthorityStatus: liveEvidence ? preview.contractAuthorityStatus : undefined,
      brokerAuthorityStatus: liveEvidence ? preview.brokerAuthorityStatus : undefined,
      supplementalAuthorityStatus: liveEvidence ? preview.supplementalAuthorityStatus : undefined,
      supplementalAuthorityType: liveEvidence ? preview.supplementalAuthorityType : undefined,
      storedAuthorityStatus: liveEvidence
        ? preview.storedAuthorityStatus
        : directory.preview.authorityStatus ?? preview.authorityStatus,
      storedAuthorityAsOf: liveEvidence
        ? preview.storedAuthorityAsOf
        : directory.preview.storedAuthorityAsOf,
      safetyRating: directory.preview.safetyRating ?? preview.safetyRating,
      powerUnits: directory.preview.powerUnits ?? preview.powerUnits,
      usdotStatus: liveEvidence ? preview.usdotStatus : undefined,
      statusCode: liveEvidence ? preview.statusCode : undefined,
      storedUsdotStatus: liveEvidence
        ? preview.storedUsdotStatus
        : directory.preview.usdotStatus ?? preview.usdotStatus,
      allowedToOperate: liveEvidence ? preview.allowedToOperate : undefined,
      storedAllowedToOperate: liveEvidence
        ? preview.storedAllowedToOperate
        : directory.preview.allowedToOperate ?? preview.allowedToOperate,
      outOfService: liveEvidence ? preview.outOfService : undefined,
      storedOutOfService: liveEvidence
        ? preview.storedOutOfService
        : directory.preview.outOfService ?? preview.outOfService,
    };
  }

  const authority = describeAuthorityLoad({
    usdot: carrier.type === 'DOT' ? carrier.value : preview?.usdot ?? directory.preview?.usdot ?? null,
    preview,
    safetyRating: preview?.safetyRating ?? null,
    lookupReason:
      effectiveLookupReason === 'ok' ? 'no_authority_fields' : effectiveLookupReason,
    storedAuthority:
      preview?.storedAuthorityStatus
        ? {
            text: preview.storedAuthorityStatus,
            asOfLabel: preview.storedAuthorityAsOf
              ? new Date(preview.storedAuthorityAsOf).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                  timeZone: 'UTC',
                })
              : 'date unavailable',
          }
        : null,
  });
  const apiLookupFailed =
    effectiveLookupReason !== 'ok' && effectiveLookupReason !== 'no_authority_fields';
  if (authority.status === 'missing' || apiLookupFailed) {
    logger.warn('dot.fmcsa_authority_lookup_failed', {
      numberType: carrier.type,
      reason:
        authority.status === 'missing' ? authority.reason ?? effectiveLookupReason : effectiveLookupReason,
      httpStatus: lookup.httpStatus,
    });
  }

  logger.info('dot.verification_completed', {
    numberType: carrier.type,
    logged,
    hasPreview: Boolean(preview),
    inDirectory: Boolean(directory.slug),
    authorityStatus: authority.status,
  });

  return {
    success: true,
    saferUrl:integrity?.officialUrl??saferUrl,
    identifierIntegrity:integrity,
    submittedIdentifierUrl:integrity&&carrier.type==='MC'?buildSaferLookupUrl(carrier):undefined,
    displayNumber: carrier.display,
    numberType: carrier.type,
    preview,
    directorySlug: directory.slug,
    directoryName: directory.name,
    logged,
    authorityLookup: {
      status: authority.status,
      reason: authority.reason,
    },
    storedAuthority: authority.storedAuthority,
  };
}
