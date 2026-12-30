/**
 * MOVE-GOOGLE-SEO-RECOVERY-001 item 6.
 * Applies Index Desk's exact /moving-to disposition. Only listed URLs change; nothing is inferred.
 */

import { getMarketPath } from '@/lib/destinations/markets';
import type { Market } from '@/lib/destinations/types';
import { MOVING_TO_INDEX_DESK_NOINDEX } from '@/lib/seo/moving-to-index-desk-20261229';

const NOINDEX = new Set(MOVING_TO_INDEX_DESK_NOINDEX);

/** True only for a city page Index Desk listed as noindex. Cluster landings are never listed. */
export function isIndexDeskNoindexCityHub(market: Market): boolean {
  if (market.isClusterParent) return false;
  return NOINDEX.has(getMarketPath(market));
}
