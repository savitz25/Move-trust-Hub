'use client';

import { useEffect } from 'react';
import { captureTrustEvent } from '@/lib/analytics/posthog/capture';
import { TRUSTHUB_EVENTS } from '@/lib/analytics/posthog/events';

/** Locality or no-match dead end. Place text only, never the full question. */
export function AskClarificationBeacon({
  type,
  placeText,
}: {
  type: 'unresolved_locality' | 'ambiguous_place' | 'no_company_match';
  placeText?: string;
}) {
  const place = (placeText ?? '').trim().slice(0, 40);
  useEffect(() => {
    captureTrustEvent(TRUSTHUB_EVENTS.SEARCH_NEEDS_CLARIFICATION, {
      surface: 'ask',
      capability: type,
      place_text: place || undefined,
    });
  }, [type, place]);
  return null;
}
