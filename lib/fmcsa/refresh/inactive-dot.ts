/** Detect FMCSA/SAFER inactive USDOT responses (API message or empty content). */
export function isInactiveSaferDotMessage(message: string | null | undefined): boolean {
  if (!message?.trim()) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('inactive') &&
    (lower.includes('safer') || lower.includes('database') || lower.includes('usdot'))
  );
}

/**
 * found: a carrier record came back.
 * inactive: FMCSA said this USDOT is inactive.
 * not_found: FMCSA answered normally with no carrier record.
 * source_error: no answer, or an error message. Says nothing about the carrier.
 */
export type DotLookupKind = 'found' | 'inactive' | 'not_found' | 'source_error';

export type DotLookupResult = {
  dot: string;
  kind: DotLookupKind;
  carrier: Record<string, unknown> | null;
  saferMessage: string | null;
};

function extractApiMessage(json: Record<string, unknown>): string | null {
  const candidates = [
    json.message,
    json.error,
    json.errorMessage,
    // Errors can also arrive as text in place of the record.
    json.content,
    (json.content as Record<string, unknown> | null)?.message,
    (json.content as Record<string, unknown> | null)?.error,
  ];

  for (const value of candidates) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/** Classify a raw FMCSA carriers/{dot} JSON payload. Null means the request failed. */
export function classifyDotLookupResponse(
  dot: string,
  json: Record<string, unknown> | null
): DotLookupResult {
  if (!json) return { dot, kind: 'source_error', carrier: null, saferMessage: null };

  const message = extractApiMessage(json);
  if (isInactiveSaferDotMessage(message)) {
    return { dot, kind: 'inactive', carrier: null, saferMessage: message };
  }

  const content = json.content as Record<string, unknown> | null | undefined;
  const carrier = content?.carrier as Record<string, unknown> | null | undefined;
  if (carrier && String(carrier.legalName ?? '').trim()) {
    return { dot, kind: 'found', carrier, saferMessage: null };
  }

  // Any other message is an error report, for example a rejected web key, and says nothing
  // about the carrier. Neither does a payload with no `content` key.
  if (message || !('content' in json)) {
    return { dot, kind: 'source_error', carrier: null, saferMessage: message };
  }
  return { dot, kind: 'not_found', carrier: carrier ?? null, saferMessage: null };
}
