/**
 * Broker signals from estimate wording.
 * An explicit "broker" is stronger than suggestive phrases.
 * Negations suppress both. This is not a verdict.
 */

export type BrokerLanguageHit =
  | { kind: 'none' }
  | { kind: 'negated' }
  | { kind: 'explicit'; phrase: string }
  | { kind: 'wording'; phrase: string };

const NEGATIONS: RegExp[] = [
  /\bwe are not a broker\b/i,
  /\bnot a broker\b/i,
  /\bwe do not use brokers\b/i,
  /\bwe don't use brokers\b/i,
  /\bno subcontractors\b/i,
  /\bwe never subcontract\b/i,
  /\bour own crews\b/i,
];

function flatten(raw: string): string {
  return raw.replace(/\r\n/g, '\n').replace(/[\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function tidy(phrase: string): string {
  return phrase.replace(/\s+/g, ' ').trim();
}

/** A pickup window or spread of 3 or more days. */
function pickupWindowPhrase(text: string): string | null {
  const patterns = [
    /pickup\s+window\s*[:\-]?\s*(\d+)\s*(?:to|-|–|—)\s*(\d+)\s*days?/i,
    /pickup\s+spread\s*[:\-]?\s*(\d+)\s*(?:to|-|–|—)\s*(\d+)\s*days?/i,
    /(\d+)\s*(?:-|–|—)\s*(\d+)\s*day\s+pickup/i,
    /(\d+)\s+to\s+(\d+)\s+day\s+pickup/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (Math.abs(end - start) >= 3) return tidy(match[0]);
  }
  return null;
}

const WORDING_PATTERNS: RegExp[] = [
  // Adjectives may sit before "network" and between "network of" and the noun.
  /\b(?:[a-z]+\s+){0,3}network of (?:[a-z0-9,+&'’-]+\s+){0,6}(?:carriers|movers|partners|haulers|moving companies)\b/i,
  /\b(?:our|a|the) (?:[a-z]+\s+){0,3}(?:carrier|mover|partner) network\b/i,
  // Plural only. "Your trusted moving partner" is marketing about the company itself.
  /\b(?:our|with|through|by|to|of) (?:(?!your\b)[a-z]+[\s,]+){0,3}(?:moving|carrier|hauling|transportation) partners\b/i,
  /\b(?:partner|affiliated|third-party|third party|contracted) (?:carrier|carriers|mover|movers)\b/i,
  /\bcarrier (?:will be|to be|is to be) (?:assigned|confirmed|determined|selected|dispatched)\b/i,
  /\b(?:booking agent|relocation consultant|move coordinator|moving coordinator)\b/i,
  /\bwe (?:arrange|coordinate|book|schedule) (?:your )?(?:move|moves|transportation|shipment)\b/i,
  /\bsubcontract(?:ed|ors?)?\b/i,
];

/**
 * Case-insensitive. Line breaks are treated as spaces so a phrase can wrap.
 */
export function detectBrokerLanguage(raw: string): BrokerLanguageHit {
  const text = flatten(raw);
  if (!text) return { kind: 'none' };
  if (NEGATIONS.some((pattern) => pattern.test(text))) return { kind: 'negated' };

  const explicit = text.match(/\bbroker\b/i);
  if (explicit) return { kind: 'explicit', phrase: tidy(explicit[0]) };

  for (const pattern of WORDING_PATTERNS) {
    const match = text.match(pattern);
    if (match) return { kind: 'wording', phrase: tidy(match[0]) };
  }
  const windowPhrase = pickupWindowPhrase(text);
  if (windowPhrase) return { kind: 'wording', phrase: windowPhrase };
  return { kind: 'none' };
}
