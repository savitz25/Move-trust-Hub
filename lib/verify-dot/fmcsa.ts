import type { CarrierNumberType, ParsedCarrierNumber } from '@/lib/verify-dot/schema';

import type { FmcsaEnrichedFields } from '@/lib/fmcsa/preview-types';

export type FmcsaPreview = FmcsaEnrichedFields & {
  identifierIntegrity?: import("@/lib/fmcsa/association-integrity").AssociationIntegrity;
  legalName?: string;
  dbaName?: string;
  physicalAddress?: string;
  phone?: string;
  usdot?: string;
  mcNumber?: string;
  authorityStatus?: string;
  statusCode?: string;
  storedAuthorityStatus?: string;
  storedAuthorityAsOf?: string;
  storedUsdotStatus?: string;
  storedAllowedToOperate?: string;
  storedOutOfService?: string;
  supplementalAuthorityStatus?: string;
  supplementalAuthorityType?: 'carrier' | 'broker' | 'unknown';
  commonAuthorityStatus?: string;
  contractAuthorityStatus?: string;
  brokerAuthorityStatus?: string;
  allowedToOperate?: string;
  safetyRating?: string;
  outOfService?: string;
  source: 'fmcsa_api' | 'directory' | 'none';
};

export type FmcsaLookupReason =
  | 'ok'
  | 'missing_web_key'
  | 'http_error'
  | 'network_error'
  | 'no_carrier'
  | 'no_authority_fields';

export type FmcsaLookupMeta = {
  reason: FmcsaLookupReason;
  httpStatus?: number;
};

/** Official FMCSA SAFER Company Snapshot — opens with number pre-filled */
export function buildSaferLookupUrl(parsed: ParsedCarrierNumber): string {
  const param = parsed.type === 'MC' ? 'MC_MX' : 'USDOT';
  const params = new URLSearchParams({
    searchtype: 'ANY',
    query_type: 'queryCarrierSnapshot',
    query_param: param,
    query_string: parsed.value,
  });
  return `https://safer.fmcsa.dot.gov/query.asp?${params.toString()}`;
}

type FmcsaApiCarrier = {
  legalName?: string;
  dbaName?: string;
  phyStreet?: string;
  phyCity?: string;
  phyState?: string;
  phyZipcode?: string;
  telephone?: string;
  allowedToOperate?: string;
  safetyRating?: string;
  oosDate?: string;
  carrierOperation?: { carrierOperationDesc?: string };
  commonAuthorityStatus?: string;
  contractAuthorityStatus?: string;
  brokerAuthorityStatus?: string;
  statusCode?: string;
};

function decodeAuthorityCode(value: string | undefined): string | undefined {
  const code = value?.trim().toUpperCase();
  if (!code) return undefined;
  if (code === 'A') return 'Active';
  if (code === 'N') return 'None';
  if (code === 'I') return 'Inactive';
  return 'Unknown';
}

function authorityFromCarrier(carrier: FmcsaApiCarrier): string | undefined {
  const parts: string[] = [];
  const common = decodeAuthorityCode(carrier.commonAuthorityStatus);
  const contract = decodeAuthorityCode(carrier.contractAuthorityStatus);
  const broker = decodeAuthorityCode(carrier.brokerAuthorityStatus);
  if (common) parts.push(`Common: ${common}`);
  if (contract) parts.push(`Contract: ${contract}`);
  if (broker) parts.push(`Broker: ${broker}`);
  return parts.length ? parts.join(' · ') : undefined;
}

async function fetchFmcsaApi(
  parsed: ParsedCarrierNumber
): Promise<{ preview: FmcsaPreview | null; lookup: FmcsaLookupMeta }> {
  const webKey = process.env.FMCSA_WEB_KEY?.trim();
  if (!webKey) return { preview: null, lookup: { reason: 'missing_web_key' } };

  const base = 'https://mobile.fmcsa.dot.gov/qc/services/carriers';
  const path =
    parsed.type === 'MC'
      ? `${base}/docket-number/MC${parsed.value}?webKey=${encodeURIComponent(webKey)}`
      : `${base}/${parsed.value}?webKey=${encodeURIComponent(webKey)}`;

  try {
    const res = await fetch(path, {
      next: { revalidate: 3600 },
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return { preview: null, lookup: { reason: 'http_error', httpStatus: res.status } };

    const json = (await res.json()) as {
      content?: { carrier?: FmcsaApiCarrier };
    };
    const c = json?.content?.carrier;
    if (!c?.legalName) return { preview: null, lookup: { reason: 'no_carrier' } };

    const address = [c.phyStreet, c.phyCity, c.phyState, c.phyZipcode]
      .filter(Boolean)
      .join(', ');
    const authorityStatus = authorityFromCarrier(c);

    return {
      preview: {
        legalName: c.legalName,
        dbaName: c.dbaName,
        physicalAddress: address || undefined,
        phone: c.telephone,
        allowedToOperate: c.allowedToOperate,
        statusCode: c.statusCode,
        usdotStatus:
          c.statusCode?.trim().toUpperCase() === 'I' ||
          c.statusCode?.trim().toUpperCase() === 'INACTIVE'
            ? 'INACTIVE'
            : c.statusCode?.trim().toUpperCase() === 'A' ||
                c.statusCode?.trim().toUpperCase() === 'ACTIVE'
              ? 'ACTIVE'
              : undefined,
        safetyRating: c.safetyRating,
        authorityStatus,
        commonAuthorityStatus: c.commonAuthorityStatus,
        contractAuthorityStatus: c.contractAuthorityStatus,
        brokerAuthorityStatus: c.brokerAuthorityStatus,
        outOfService: c.oosDate ? 'Yes' : undefined,
        source: 'fmcsa_api',
      },
      // This census call often returns a safety letter and allowedToOperate
      // without operating-authority fields. That is a missing record, not Not Authorized.
      lookup: { reason: authorityStatus ? 'ok' : 'no_authority_fields' },
    };
  } catch {
    return { preview: null, lookup: { reason: 'network_error' } };
  }
}

/** Optional FMCSA API + always returns SAFER URL */
export async function resolveCarrierPreview(
  parsed: ParsedCarrierNumber,
  directoryPreview?: FmcsaPreview | null
): Promise<{ saferUrl: string; preview: FmcsaPreview | null; lookup: FmcsaLookupMeta }> {
  const saferUrl = buildSaferLookupUrl(parsed);

  const api = await fetchFmcsaApi(parsed);
  if (api.preview && api.lookup.reason === 'ok') {
    return {
      saferUrl,
      preview: {
        ...api.preview,
        outOfService: api.preview.outOfService ?? directoryPreview?.outOfService,
      },
      lookup: api.lookup,
    };
  }

  if (directoryPreview?.authorityStatus?.trim()) {
    if (api.preview && api.lookup.reason === 'no_authority_fields') {
      return {
        saferUrl,
        preview: {
          ...api.preview,
          outOfService: api.preview.outOfService ?? directoryPreview.outOfService,
        },
        lookup: api.lookup,
      };
    }

    return {
      saferUrl,
      preview: api.preview
        ? {
            ...api.preview,
            ...directoryPreview,
            legalName: directoryPreview.legalName ?? api.preview.legalName,
            physicalAddress: directoryPreview.physicalAddress ?? api.preview.physicalAddress,
            safetyRating: directoryPreview.safetyRating ?? api.preview.safetyRating,
            allowedToOperate: directoryPreview.allowedToOperate ?? api.preview.allowedToOperate,
            outOfService:
              directoryPreview.outOfService?.trim() || api.preview.outOfService,
          }
        : directoryPreview,
      lookup: api.lookup,
    };
  }

  if (api.preview) {
    return { saferUrl, preview: api.preview, lookup: api.lookup };
  }

  if (directoryPreview) {
    return { saferUrl, preview: directoryPreview, lookup: api.lookup };
  }

  return { saferUrl, preview: null, lookup: api.lookup };
}

export function carrierTypeLabel(type: CarrierNumberType): string {
  return type === 'MC' ? 'MC Number' : 'USDOT Number';
}
