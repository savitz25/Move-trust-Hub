import { buildFmcsaSaferUrl, normalizeUsdot } from '@/lib/trust/license-verification';
import {
  reviewedSaferSnapshots,
  type ReviewedSaferSnapshot,
} from '@/lib/fmcsa/reviewed-safer-snapshots';

export type SaferHhgCategory =
  | 'hhg-carrier'
  | 'hhg-broker'
  | 'hhg-carrier-broker'
  | 'not-hhg'
  | 'inactive'
  | 'unknown';

export type SaferOutOfServiceOrder = 'no-order' | 'order';

export type SaferHhgEvidence = {
  usdot: string;
  category: SaferHhgCategory;
  authorityText: string;
  usdotStatus: string;
  mcNumbers: string[];
  lookupDate: string | null;
  saferAsOf: string | null;
  url: string;
  /** Null when the lookup did not capture an out-of-service result. */
  outOfServiceOrder: SaferOutOfServiceOrder | null;
  outOfServiceDate: string | null;
};

const CARRIER_HHG = /\bmotor carrier of household goods\b/i;
const BROKER_HHG = /\bbroker of household goods\b/i;
const PROPERTY_EXCEPT_HHG = /except household goods/i;

function statusKind(status: string): 'active' | 'inactive' | 'unknown' {
  const value = status.trim().toLowerCase();
  if (!value) return 'unknown';
  if (/\b(out of service|inactive|not authorized)\b/.test(value)) return 'inactive';
  if (/\bactive\b/.test(value)) return 'active';
  return 'unknown';
}

function statusFromAuthorityText(authorityText: string): string {
  const match = authorityText.match(/usdot status:\s*([^.]+)/i);
  return match?.[1]?.trim() || '';
}

/**
 * Parse a SAFER operating-authority line.
 * "Household Goods" inside "Except Household Goods" is not household-goods authority.
 * A household-goods freight forwarder is not a household-goods motor carrier.
 */
export function parseSaferHhgAuthority(
  authorityText: string,
  usdotStatus: string
): Pick<SaferHhgEvidence, 'category' | 'usdotStatus'> {
  const status = usdotStatus.trim() || statusFromAuthorityText(authorityText);
  const kind = statusKind(status);
  if (kind === 'inactive') {
    return { category: 'inactive', usdotStatus: status || 'inactive' };
  }
  if (kind !== 'active') {
    return { category: 'unknown', usdotStatus: status };
  }

  const text = authorityText.trim();
  if (!text) return { category: 'unknown', usdotStatus: status };

  const carrier = CARRIER_HHG.test(text);
  const broker = BROKER_HHG.test(text);
  // Property-only lines mention household goods only inside the exception.
  if (!carrier && !broker) {
    return { category: PROPERTY_EXCEPT_HHG.test(text) || text ? 'not-hhg' : 'unknown', usdotStatus: status };
  }
  if (carrier && broker) return { category: 'hhg-carrier-broker', usdotStatus: status };
  if (carrier) return { category: 'hhg-carrier', usdotStatus: status };
  return { category: 'hhg-broker', usdotStatus: status };
}

export function evidenceFromReviewedSnapshot(snapshot: ReviewedSaferSnapshot): SaferHhgEvidence {
  const parsed = parseSaferHhgAuthority(snapshot.authorityText, statusFromAuthorityText(snapshot.authorityText));
  const capturedOrder =
    snapshot.outOfServiceOrder === 'no-order' || snapshot.outOfServiceOrder === 'order'
      ? snapshot.outOfServiceOrder
      : null;
  return {
    usdot: normalizeUsdot(snapshot.usdot),
    category: parsed.category,
    authorityText: snapshot.authorityText,
    usdotStatus: parsed.usdotStatus,
    mcNumbers: [...snapshot.mcNumbers],
    lookupDate: snapshot.retrievedAt || null,
    saferAsOf: snapshot.asOf || null,
    url: snapshot.url || buildFmcsaSaferUrl(snapshot.usdot),
    outOfServiceOrder: capturedOrder,
    outOfServiceDate: capturedOrder ? snapshot.outOfServiceDate ?? null : null,
  };
}

const reviewedByUsdot = new Map(
  reviewedSaferSnapshots.map((snapshot) => {
    const evidence = evidenceFromReviewedSnapshot(snapshot);
    return [evidence.usdot, evidence] as const;
  })
);

/** Server-side lookup keyed by USDOT. Holds only reviewed snapshots already in the repo. */
export function lookupSaferHhgEvidence(usdot: string | null | undefined): SaferHhgEvidence | null {
  const key = normalizeUsdot(usdot ?? '');
  if (!key || key === '0') return null;
  return reviewedByUsdot.get(key) ?? null;
}

function usdotStatusCaptured(status: string | null | undefined): boolean {
  return Boolean(status?.trim());
}

function usdotStatusActive(status: string | null | undefined): boolean {
  return statusKind(status ?? '') === 'active';
}

/**
 * Interstate eligibility needs the household-goods line, an ACTIVE USDOT,
 * and an explicit no-order out-of-service result from the same lookup.
 * A missing USDOT status or out-of-service result is unknown.
 */
export function saferEvidencePasses(evidence: SaferHhgEvidence | null): boolean {
  if (!evidence?.lookupDate?.trim()) return false;
  if (!usdotStatusCaptured(evidence.usdotStatus) || !usdotStatusActive(evidence.usdotStatus)) return false;
  if (evidence.outOfServiceOrder !== 'no-order') return false;
  return (
    evidence.category === 'hhg-carrier' ||
    evidence.category === 'hhg-broker' ||
    evidence.category === 'hhg-carrier-broker'
  );
}

export function saferEvidenceUnknown(evidence: SaferHhgEvidence | null): boolean {
  if (!evidence) return true;
  if (!evidence.lookupDate?.trim()) return true;
  if (!usdotStatusCaptured(evidence.usdotStatus)) return true;
  if (evidence.outOfServiceOrder == null) return true;
  return evidence.category === 'unknown';
}

export function formatSaferLookupDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function saferEvidenceSentence(evidence: SaferHhgEvidence): string {
  const checked = evidence.lookupDate ? formatSaferLookupDate(evidence.lookupDate) : '';
  if (evidence.category === 'hhg-carrier-broker') {
    return `Household mover and broker authority confirmed on FMCSA SAFER, checked ${checked}`;
  }
  if (evidence.category === 'hhg-broker') {
    return `Household-goods broker authority confirmed on FMCSA SAFER, checked ${checked}`;
  }
  return `Household mover authority confirmed on FMCSA SAFER, checked ${checked}`;
}
