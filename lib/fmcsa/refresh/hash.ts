import { createHash } from 'crypto';
import {
  deriveUsdotStatus,
  extractEntityType,
  extractPowerUnits,
  formatAuthorityStatus,
} from '@/lib/fmcsa/carrier-fields';
import { verifiedComplaintCount } from '@/lib/fmcsa/complaint-evidence';
import type { FmcsaCarrierSnapshot } from '@/lib/fmcsa/refresh/types';

/**
 * Deterministic hash of FMCSA carrier fields used for change detection.
 * Complaint-evidence provenance is stored separately. A new retrieval time
 * for the same verified count does not change this hash, and the refresh
 * still saves that retrieval time.
 */
export function computeFmcsaDataHash(snapshot: FmcsaCarrierSnapshot): string {
  const carrier = snapshot.raw;
  const payload = JSON.stringify({
    dot: snapshot.dotNumber,
    mc: snapshot.mcNumber ?? '',
    entityType: extractEntityType(carrier) ?? '',
    usdotStatus: deriveUsdotStatus(carrier),
    powerUnits: extractPowerUnits(carrier) ?? '',
    authorityStatus: formatAuthorityStatus(carrier) ?? '',
    allowed: snapshot.allowedToOperate,
    authority: snapshot.authorityActive,
    oos: snapshot.outOfService,
    safety: snapshot.safetyRating,
    complaints:
      snapshot.complaintEvidence?.status === 'unavailable'
        ? null
        : verifiedComplaintCount(snapshot) ?? snapshot.complaintsLast12m,
    shipments: snapshot.shipments,
    revoked: snapshot.revocationDate ?? '',
    commonAuth: snapshot.commonAuthorityStatus ?? '',
    brokerAuth: snapshot.brokerAuthorityStatus ?? '',
  });
  return createHash('sha256').update(payload).digest('hex');
}