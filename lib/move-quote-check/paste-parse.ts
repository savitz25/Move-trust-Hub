/**
 * Phase 2 — client-side estimate text assist (deterministic patterns only).
 * Prefills questionnaire suggestions; never claims full document understanding.
 */

import type {
  CompanyRole,
  EstimateType,
  MoveScope,
  PaymentMethod,
  QuoteCheckAnswers,
  ValuationType,
  YesNoUnsure,
} from '@/lib/move-quote-check/types';
import { detectBrokerLanguage } from '@/lib/move-quote-check/broker-language';

/** Clauses read from pasted or uploaded text only. The form has no question for them. */
export type PastedClauses = {
  /** Shuttle service is excluded from the total or billed on its own. */
  shuttleExcluded?: YesNoUnsure;
  /** The inventory covers only some rooms. */
  partialInventory?: YesNoUnsure;
};

export type AnswersWithClauses = QuoteCheckAnswers & PastedClauses;

export type PasteSuggestion = {
  field: keyof AnswersWithClauses;
  value: AnswersWithClauses[keyof AnswersWithClauses];
  note: string;
  confidence: 'high' | 'medium';
};

export type PasteParseResult = {
  suggestions: PasteSuggestion[];
  /** Short list of what was noticed (for UI) */
  notices: string[];
};

const STATE_CODE =
  'AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC';

const STATE_NAMES: [string, string][] = [
  ['new hampshire', 'NH'],
  ['new jersey', 'NJ'],
  ['new mexico', 'NM'],
  ['new york', 'NY'],
  ['north carolina', 'NC'],
  ['north dakota', 'ND'],
  ['rhode island', 'RI'],
  ['south carolina', 'SC'],
  ['south dakota', 'SD'],
  ['west virginia', 'WV'],
  ['district of columbia', 'DC'],
  ['alabama', 'AL'],
  ['alaska', 'AK'],
  ['arizona', 'AZ'],
  ['arkansas', 'AR'],
  ['california', 'CA'],
  ['colorado', 'CO'],
  ['connecticut', 'CT'],
  ['delaware', 'DE'],
  ['florida', 'FL'],
  ['georgia', 'GA'],
  ['hawaii', 'HI'],
  ['idaho', 'ID'],
  ['illinois', 'IL'],
  ['indiana', 'IN'],
  ['iowa', 'IA'],
  ['kansas', 'KS'],
  ['kentucky', 'KY'],
  ['louisiana', 'LA'],
  ['maine', 'ME'],
  ['maryland', 'MD'],
  ['massachusetts', 'MA'],
  ['michigan', 'MI'],
  ['minnesota', 'MN'],
  ['mississippi', 'MS'],
  ['missouri', 'MO'],
  ['montana', 'MT'],
  ['nebraska', 'NE'],
  ['nevada', 'NV'],
  ['ohio', 'OH'],
  ['oklahoma', 'OK'],
  ['oregon', 'OR'],
  ['pennsylvania', 'PA'],
  ['tennessee', 'TN'],
  ['texas', 'TX'],
  ['utah', 'UT'],
  ['vermont', 'VT'],
  ['virginia', 'VA'],
  ['washington', 'WA'],
  ['wisconsin', 'WI'],
  ['wyoming', 'WY'],
];

function stateInSegment(segment: string): string | null {
  const comma = segment.match(new RegExp(`,\\s*(${STATE_CODE})\\b`, 'i'));
  if (comma?.[1]) return comma[1].toUpperCase();
  // "Hoboken NJ 07030" has no comma. Check the code before a full state name so
  // "Washington NJ 07882" stays New Jersey instead of matching the city name.
  const codeZip = segment.match(
    new RegExp(`\\b(${STATE_CODE})\\s+\\d{5}(?:-\\d{4})?\\b`, 'i')
  );
  if (codeZip?.[1]) return codeZip[1].toUpperCase();
  const lower = segment.toLowerCase();
  for (const [name, code] of STATE_NAMES) {
    if (lower.includes(name)) return code;
  }
  return null;
}

const ORIGIN_LABEL = '(?:pickup|origin|loading)';
// "Delivery:" is a destination. "Delivery window:" and "Delivery spread:" are not.
const DESTINATION_LABEL = '(?:destination|unloading|delivery(?!\\s+(?:window|spread)))';

const MAX_LABEL_WORDS = 2;

/** Words that describe the deposit, so they stay out of the next field label. */
const DEPOSIT_TERM =
  /^(?:non-?refundable|refundable|within|days?)$/i;

function isDepositTermWord(word: string): boolean {
  return DEPOSIT_TERM.test(word);
}

/** A decimal in $300.00 is not the end of a sentence. */
function isDecimalPoint(text: string, index: number): boolean {
  return (
    text[index] === '.' &&
    index > 0 &&
    index + 1 < text.length &&
    /\d/.test(text[index - 1]) &&
    /\d/.test(text[index + 1])
  );
}

function indexOfSentenceDot(text: string): number {
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '.' && !isDecimalPoint(text, i)) return i;
  }
  return -1;
}

function lastIndexOfSentenceDot(text: string): number {
  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i] === '.' && !isDecimalPoint(text, i)) return i;
  }
  return -1;
}

const STREET_OR_UNIT =
  /^(?:street|st|avenue|ave|road|rd|drive|dr|lane|ln|boulevard|blvd|court|ct|place|pl|way|circle|cir|terrace|ter|parkway|pkwy|highway|hwy|apt|apartment|suite|unit|ste|floor|bldg|building)$/i;

const STATE_NAME_SET = new Set(STATE_NAMES.map(([name]) => name));

function isStateCodeWord(word: string): boolean {
  return new RegExp(`^(?:${STATE_CODE})$`, 'i').test(word);
}

/** True when this word still belongs to the address, not the next label. */
function endsAddress(words: string[], index: number): boolean {
  const word = words[index];
  if (/\d/.test(word)) return true;
  if (STREET_OR_UNIT.test(word)) return true;
  if (isStateCodeWord(word)) return true;
  const lower = word.toLowerCase();
  if (STATE_NAME_SET.has(lower)) return true;
  const prev = index > 0 ? words[index - 1].toLowerCase() : '';
  if (prev && STATE_NAME_SET.has(`${prev} ${lower}`)) return true;
  const prev2 = index > 1 ? words[index - 2].toLowerCase() : '';
  if (prev && prev2 && STATE_NAME_SET.has(`${prev2} ${prev} ${lower}`)) return true;
  return false;
}

/**
 * Any "Label:" field, including labels this parser does not score.
 * A colon is required so "non-refundable" and "deposit is" stay in the sentence.
 * The token touching the colon is always part of the label, even when it is a
 * state code ("Customer ID:") or a number ("Address 2:"). Earlier words still
 * stop at the street, the city, or a deposit term, so "Florida Delivery:" stays
 * "Delivery:" and "non-refundable Total:" stays "Total:".
 * Returns the index of the label word, or -1.
 */
function indexOfFieldLabel(segment: string): number {
  const colonRe = /:/g;
  let colon: RegExpExecArray | null;
  const token = "(?:[A-Za-z][A-Za-z0-9.&'/-]*|\\d{1,6})";
  while ((colon = colonRe.exec(segment)) !== null) {
    const before = segment.slice(0, colon.index);
    const tail = before.match(new RegExp(`${token}(?:\\s+${token}){0,5}\\s*$`));
    if (!tail || tail.index === undefined) continue;
    const words = tail[0].trim().split(/\s+/);
    const kept: string[] = [];
    for (let i = words.length - 1; i >= 0 && kept.length < MAX_LABEL_WORDS; i--) {
      if (kept.length > 0 && (endsAddress(words, i) || isDepositTermWord(words[i]))) break;
      kept.push(words[i]);
    }
    if (kept.length === 0) continue;
    kept.reverse();
    const label = kept.join(' ');
    if (/^https?$/i.test(label)) continue;
    if (!kept.some((word) => /[A-Za-z]{2,}/.test(word))) continue;
    const rel = tail[0].trimEnd().lastIndexOf(label);
    if (rel < 0) continue;
    return tail.index + rel;
  }
  return -1;
}

function hasCityAndState(segment: string): boolean {
  const codeZip = segment.match(
    new RegExp(`\\b(?:${STATE_CODE})\\s+\\d{5}(?:-\\d{4})?\\b`, 'i')
  );
  if (codeZip && codeZip.index !== undefined) {
    return /[A-Za-z]{2,}/.test(segment.slice(0, codeZip.index));
  }
  const comma = segment.match(new RegExp(`,\\s*(?:${STATE_CODE})\\b`, 'i'));
  if (comma && comma.index !== undefined) {
    return /[A-Za-z]{2,}/.test(segment.slice(0, comma.index));
  }
  const lower = segment.toLowerCase();
  for (const [name] of STATE_NAMES) {
    const at = lower.lastIndexOf(name);
    if (at <= 0) continue;
    const after = lower.slice(at + name.length).trim();
    if (after && !/^\d{5}(?:-\d{4})?$/.test(after)) continue;
    const before = lower.slice(0, at).replace(/[^a-z]+/g, ' ').trim();
    if (before) return true;
  }
  return false;
}

function isAddressContinuation(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > 80 || /[.!?]/.test(t)) return false;
  if (indexOfFieldLabel(t) === 0) return false;
  if (new RegExp(`,\\s*(?:${STATE_CODE})\\b`, 'i').test(t)) return true;
  if (new RegExp(`\\b(?:${STATE_CODE})\\s+\\d{5}(?:-\\d{4})?\\b`, 'i').test(t)) return true;
  const lower = t.toLowerCase();
  for (const [name] of STATE_NAMES) {
    const at = lower.lastIndexOf(name);
    if (at < 0) continue;
    const after = lower.slice(at + name.length).trim();
    if (after && !/^\d{5}(?:-\d{4})?$/.test(after)) continue;
    const before = lower.slice(0, at).trim();
    const words = before ? before.split(/\s+/) : [];
    if (words.length >= 1 && words.length <= 4) return true;
  }
  return /^(?:\d{1,6}\s+\S|apt\.?\b|suite\b|unit\b|ste\.?\b|#\s*\w)/i.test(t);
}

function labeledSegment(text: string, label: string): string | null {
  const opener = new RegExp(`${label}\\s*[:\\-]\\s*`, 'i');
  const found = opener.exec(text);
  if (!found || found.index === undefined) return null;
  const valueStart = found.index + found[0].length;
  const rest = text.slice(valueStart);
  let end = rest.length;
  const nl = rest.indexOf('\n');
  const dot = rest.indexOf('.');
  if (nl >= 0) end = Math.min(end, nl);
  if (dot >= 0) end = Math.min(end, dot);
  const first = rest.slice(0, end);
  const labelAt = indexOfFieldLabel(first);
  const stoppedByLabel = labelAt >= 0;
  const segment = (stoppedByLabel ? first.slice(0, labelAt) : first).trim();
  if (!segment) return null;
  const stoppedByPeriod = dot >= 0 && (nl < 0 || dot <= nl);
  if (stoppedByLabel || nl < 0 || stoppedByPeriod || hasCityAndState(segment)) return segment;

  let combined = segment;
  const lines = rest.slice(end + 1).split('\n');
  for (let i = 0; i < lines.length && i < 3; i++) {
    if (hasCityAndState(combined)) break;
    const raw = lines[i].trim();
    if (!raw) break;
    const cut = indexOfFieldLabel(raw);
    const piece = (cut > 0 ? raw.slice(0, cut) : cut === 0 ? '' : raw).trim();
    if (!piece || !isAddressContinuation(piece)) break;
    combined = `${combined} ${piece}`.trim();
    if (cut >= 0 || hasCityAndState(combined)) break;
  }
  return combined;
}

const FEE_WORD = String.raw`fees?|charges?|penalt(?:y|ies)|surcharges?`;
const SUBJECT_GLUE =
  /^(?:and|or|no|not|nor|a|an|the|is|are|was|were|be|been|being|within|of|to|for|with|plus|also|but|if|when|that|this|any|all|our|your|applies|apply|required|due|amount|payment|balance|which|it|portion|sum)$/i;

/**
 * Start of a different fee or service. The index is the first word of that
 * phrase, so deposit words before it ("non-refundable", "7 days", "no") stay.
 */
function otherMoneySubject(segment: string): number {
  const feeRe = new RegExp(`\\b(?:${FEE_WORD})\\b`, 'gi');
  let match: RegExpExecArray | null;
  while ((match = feeRe.exec(segment)) !== null) {
    const before = segment.slice(0, match.index);
    const words = [...before.matchAll(/[A-Za-z][A-Za-z0-9.&'/-]*/g)];
    let nameAt: number | null = null;
    let depositFee = false;
    for (let i = words.length - 1; i >= 0 && words.length - 1 - i < 3; i--) {
      const word = words[i][0];
      const at = words[i].index ?? 0;
      const after = before.slice(at + word.length, nameAt ?? before.length);
      if (!/^\s*$/.test(after)) break;
      if (SUBJECT_GLUE.test(word) || isDepositTermWord(word)) break;
      if (/^deposit$/i.test(word)) {
        depositFee = true;
        break;
      }
      nameAt = at;
    }
    if (depositFee && nameAt == null) continue;
    return nameAt ?? match.index;
  }

  const serviceRe = new RegExp(
    `\\b([A-Za-z][A-Za-z0-9.&'/-]*)\\s+(?:is|are)\\s+non-?refundable\\b`,
    'gi'
  );
  while ((match = serviceRe.exec(segment)) !== null) {
    const word = match[1];
    if (/^deposit$/i.test(word) || SUBJECT_GLUE.test(word) || isDepositTermWord(word)) continue;
    if (new RegExp(`^(?:${FEE_WORD})$`, 'i').test(word)) continue;
    return match.index;
  }
  return -1;
}

/** Text around one "deposit", stopped at the next label, sentence, or other fee. */
function depositClauses(text: string): string[] {
  const clauses: string[] = [];
  const re = /\bdeposit\b/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const before = text.slice(0, match.index);
    let start = 0;
    const nl = before.lastIndexOf('\n');
    const dot = lastIndexOfSentenceDot(before);
    if (nl >= 0) start = nl + 1;
    if (dot >= 0) start = Math.max(start, dot + 1);
    const look = before.slice(start);
    if (indexOfFieldLabel(look) >= 0 || otherMoneySubject(look) >= 0) start = match.index;

    const rest = text.slice(match.index + match[0].length);
    let end = rest.length;
    const restNl = rest.indexOf('\n');
    const restDot = indexOfSentenceDot(rest);
    if (restNl >= 0) end = Math.min(end, restNl);
    if (restDot >= 0) end = Math.min(end, restDot);
    const window = rest.slice(0, end);
    const labelAt = indexOfFieldLabel(window);
    if (labelAt >= 0) end = Math.min(end, labelAt);
    const subjectAt = otherMoneySubject(rest.slice(0, end));
    if (subjectAt >= 0) end = Math.min(end, subjectAt);
    clauses.push(text.slice(start, match.index + match[0].length + end));
  }
  return clauses;
}

/** Gap that may contain $300.00 and must not treat that decimal as a period. */
const CLAUSE_GAP = String.raw`(?:[^\n.]|\.(?=\d))`;

function clauseSaysDepositNonRefundable(clause: string): boolean {
  if (
    new RegExp(
      String.raw`\bnon-?refundable(?:\s+(?:initial|required|upfront|booking|the|a|an|\$?\d[\d,]*(?:\.\d{2})?)){0,4}\s+deposit\b`,
      'i'
    ).test(clause)
  ) {
    return true;
  }
  const re = new RegExp(String.raw`\bdeposit\b(${CLAUSE_GAP}{0,80}?)\bnon-?refundable\b`, 'gi');
  let match: RegExpExecArray | null;
  while ((match = re.exec(clause)) !== null) {
    if (indexOfFieldLabel(match[1]) !== -1) continue;
    if (otherMoneySubject(match[1]) !== -1) continue;
    if (/\brefundable\b/i.test(match[1].replace(/non-?refundable/gi, ''))) continue;
    return true;
  }
  return false;
}

/** Days tied to a non-refundable deposit, on the deposit's own clause only. */
function nonRefundableWindowDays(text: string): string | null {
  for (const clause of depositClauses(text)) {
    if (!clauseSaysDepositNonRefundable(clause)) continue;
    const after = new RegExp(
      String.raw`\bnon-?refundable\b(${CLAUSE_GAP}{0,80}?)(\d{1,3})\s+days\b`,
      'gi'
    );
    let match: RegExpExecArray | null;
    while ((match = after.exec(clause)) !== null) {
      if (indexOfFieldLabel(match[1]) !== -1) continue;
      if (otherMoneySubject(match[1]) !== -1) continue;
      return String(Number(match[2]));
    }
    const before = new RegExp(
      String.raw`\bwithin\s+(\d{1,3})\s+days\b(${CLAUSE_GAP}{0,80}?)\bnon-?refundable\b`,
      'gi'
    );
    while ((match = before.exec(clause)) !== null) {
      if (indexOfFieldLabel(match[2]) !== -1) continue;
      if (otherMoneySubject(match[2]) !== -1) continue;
      if (!/\bdeposit\b/i.test(match[2])) continue;
      return String(Number(match[1]));
    }
  }
  return null;
}

function depositMarkedNonRefundable(text: string): boolean {
  return depositClauses(text).some(clauseSaysDepositNonRefundable);
}

/** Spells every "not refundable" variant the way the deposit rules read it. */
function normalizeRefundWording(text: string): string {
  return text
    .replace(/\b(?:non[\s\-‐‑–]*|not\s+|isn['’]t\s+|aren['’]t\s+)refundable\b/gi, 'non-refundable')
    .replace(
      /\b(?:(?:will|can|shall)\s+not|cannot|can['’]t|won['’]t)\s+be\s+refunded\b/gi,
      'is non-refundable'
    )
    .replace(
      /\b(?:no\s+refunds?\s+(?:of|on|for)|(?:do|does|will)\s+not\s+refund)\s+(?:(?:the|any|your|booking)\s+)*deposits?\b/gi,
      'non-refundable deposit'
    )
    .replace(/\bdeposits\b/gi, 'deposit');
}

/** Sentences, with wrapped lines joined. A new line that starts lowercase is a wrap. */
function sentences(text: string): string[] {
  return text
    .replace(/[ \t]*\n[ \t]*(?=[a-z(])/g, ' ')
    .split(/\n+|[.;!?](?=\s|$)/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const SURVEY = String.raw`(?:survey|walk-?\s?through)`;
const WAIVER_GAP = String.raw`(?:(?:the|a|an|any|all|my|our|your|their|his|her|its|this|right|rights|option|requirement|to|of|for|in|writing|hereby|on|and|or|physical|in-home|in|home|on-site|onsite|site|pre-move|visual|virtual|video|written|free|household|goods|shipment)[\s,/]+){0,14}`;
const WAIVE_THEN_SURVEY = new RegExp(
  String.raw`\b(?:waiv(?:e|es|ed|ing|er)|declin(?:e|es|ed)|opt(?:s|ed)?\s+out\s+of)[\s,]+${WAIVER_GAP}${SURVEY}\b(?!\s+(?:fees?|charges?|costs?)\b)`,
  'i'
);
const SURVEY_THEN_WAIVED = new RegExp(
  String.raw`\b${SURVEY}\b[\s:()\-–—]*(?:(?:of|the|household|goods|requirement|has|have|been|was|were|is|are|hereby|status)[\s:]+){0,8}waive(?:d|r)\b(?!\s*(?:form\s+)?[:\-–]?\s*(?:no|none|n\/a|not|declined|is|are|may|must|can|available|optional)\b)`,
  'i'
);
/** "Not waived", or a sentence that only describes the option to waive. */
const NOT_A_WAIVER =
  /(?:\b(?:not|never|cannot|if|unless|until|may|can|could|might|elect|option|wish(?:es)?|want(?:s)?|able|allowed|choose)\b|n['’]t\b)[^,]{0,40}$/i;

function surveyIsWaived(text: string): boolean {
  return sentences(text).some((sentence) => {
    const match = sentence.match(WAIVE_THEN_SURVEY) ?? sentence.match(SURVEY_THEN_WAIVED);
    return match != null && !NOT_A_WAIVER.test(sentence.slice(0, match.index));
  });
}

const ROOM = String.raw`(?:kitchen|(?:bed|bath|living|dining|family|laundry)\s?rooms?|garage|basement|attic|den|patio|shed|closets?|nursery|(?:first|second|main|upper|lower)\s+floor)s?`;
const ATTACHED = String.raw`(?:attached|included|provided|enclosed|supplied|prepared|completed|available|on\s+file)`;
const INVENTORY = String.raw`inventory(?:\s+(?:list|sheet|form|schedule))?`;

const PARTIAL_INVENTORY: RegExp[] = [
  // "Inventory attached for kitchen and bedrooms only", "Inventory covers only the garage"
  new RegExp(String.raw`\b${INVENTORY}\b[^:]{0,60}?:?[^:]{0,40}\b${ROOM}\b[^:]{0,40}\bonly\b`, 'i'),
  new RegExp(String.raw`\b${INVENTORY}\b[^:]{0,50}\b(?:only|limited\s+to)\b[^:]{0,40}\b${ROOM}\b`, 'i'),
  new RegExp(String.raw`\bonly\b[^:]{0,60}\b${ROOM}\b[^:]{0,40}\b(?:inventoried|(?:on|in)\s+the\s+(?:itemized\s+)?inventory)\b`, 'i'),
  // "Inventory does not include the garage", "Garage not inventoried"
  new RegExp(String.raw`\b${INVENTORY}\b\s+(?:(?:does|do|did)\s+not\s+(?:include|cover|list)|excludes|omits)\b[^:]{0,40}\b${ROOM}\b`, 'i'),
  new RegExp(String.raw`\b${ROOM}\b[^:,]{0,30}\bnot\s+(?:yet\s+)?(?:been\s+)?(?:inventoried|(?:on|in)\s+the\s+(?:itemized\s+)?inventory)\b`, 'i'),
  new RegExp(String.raw`\bno\s+(?:itemized\s+)?${INVENTORY}\b[^:]{0,30}\bfor\b[^:]{0,30}\b${ROOM}\b`, 'i'),
  // "Partial inventory attached", "Inventory is incomplete"
  new RegExp(String.raw`\b(?:partial|incomplete)\s+(?:itemized\s+)?${INVENTORY}\s+(?:is\s+|was\s+)?${ATTACHED}\b`, 'i'),
  new RegExp(String.raw`\b${INVENTORY}\s*(?::|is|was)\s*(?:only\s+)?(?:partial|incomplete|not\s+complete)\b`, 'i'),
];

function inventoryIsPartial(text: string): boolean {
  return sentences(text).some((sentence) =>
    PARTIAL_INVENTORY.some((pattern) => {
      const match = sentence.match(pattern);
      return match != null && !/\b(?:if|unless)\b[^,]*$/i.test(sentence.slice(0, match.index));
    })
  );
}

const MISSING_INVENTORY: RegExp[] = [
  /\bno itemized inventory\b/i,
  /\bwithout an? itemized inventory\b/i,
  new RegExp(String.raw`\bno\s+(?:(?:written|detailed|complete)\s+)?${INVENTORY}\s+(?:(?:is|was|has\s+been)\s+)?${ATTACHED}\b`, 'i'),
  new RegExp(String.raw`\b${INVENTORY}\s*(?::|is|was|has|isn['’]t|wasn['’]t)?\s*(?:not\s+)?(?:yet\s+)?(?:been\s+)?(?:yet\s+)?${ATTACHED}\b`, 'i'),
  /\bitemized inventory(?:\s+(?:list|sheet))?\s*:\s*(?:none|no|n\/a|missing)\b/i,
  /\b(?:does|do)\s+not\s+(?:include|have|contain)\s+an?\s+(?:itemized\s+)?inventory\b/i,
];

function inventoryIsMissing(text: string): boolean {
  return sentences(text).some((sentence) =>
    MISSING_INVENTORY.some((pattern) => {
      const match = sentence.match(pattern);
      if (!match) return false;
      // The fourth pattern also matches "inventory attached". It needs its own "not".
      if (/^inventory/i.test(match[0]) && !/\bnot\b|n['’]t\b/i.test(match[0])) return false;
      // "Items missing from the inventory is not included" is about the items.
      return !/\b(?:from|on|in|outside)\s+(?:the|your|this|our)\s+(?:itemized\s+)?$/i.test(
        sentence.slice(0, match.index)
      );
    })
  );
}

const SHUTTLE_EXTRA = String.raw`(?:not\s+(?:included|covered|part\s+of)|excluded|extra|additional|separate(?:ly)?|billed|charged|may\s+apply)`;
const SHUTTLE_THEN_EXTRA = new RegExp(String.raw`\bshuttle\b([^:]{0,70}?:?[^:]{0,20}?)\b${SHUTTLE_EXTRA}\b`, 'i');
const EXTRA_THEN_SHUTTLE =
  /\b(?:(?:does|do)\s+not\s+(?:include|cover)|not\s+includ(?:ed|ing)|exclud(?:es|ed|ing)|exclusions?|exclusive\s+of|(?:additional|extra|separate)\s+(?:charges?|fees?|costs?)(?:\s+(?:may\s+)?(?:apply|for))*)\b([^.;]{0,80}?)\bshuttle\b/i;
/** Wording that settles the shuttle before the extra charge is named. */
const SHUTTLE_SETTLED = /\b(?:no|not|never|without|free|includ(?:e|es|ed|ing)|waived)\b/i;

function shuttleIsExtra(text: string): boolean {
  return sentences(text).some((sentence) => {
    const after = sentence.match(SHUTTLE_THEN_EXTRA);
    if (
      after &&
      !SHUTTLE_SETTLED.test(after[1]) &&
      !/\b(?:no|free|includ(?:es|ed|ing))\s+(?:a\s+)?$/i.test(sentence.slice(0, after.index))
    ) {
      return true;
    }
    const before = sentence.match(EXTRA_THEN_SHUTTLE);
    return (
      before != null &&
      !SHUTTLE_SETTLED.test(before[1]) &&
      !/\b(?:no|without|not)\s+(?:any\s+)?$/i.test(sentence.slice(0, before.index)) &&
      !/^\s*(?:service\s+)?(?:is\s+)?included\b/i.test(
        sentence.slice((before.index ?? 0) + before[0].length)
      )
    );
  });
}

/** Interstate when labeled origin and destination states differ. */
export function parseMoveScope(raw: string): MoveScope {
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const origin = labeledSegment(text, ORIGIN_LABEL);
  const destination = labeledSegment(text, DESTINATION_LABEL);
  const originState = origin ? stateInSegment(origin) : null;
  const destinationState = destination ? stateInSegment(destination) : null;
  if (originState && destinationState) {
    return originState === destinationState ? 'intrastate' : 'interstate';
  }
  if (/\bintrastate\b/i.test(text) && !/\binterstate\b/i.test(text)) return 'intrastate';
  if (/\binterstate\b/i.test(text)) return 'interstate';
  return 'unknown';
}

function moneyCandidates(text: string): number[] {
  const out: number[] = [];
  const re =
    /(?:\$|USD\s*)(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const n = Number(m[1].replace(/,/g, ''));
    if (Number.isFinite(n) && n >= 50 && n <= 500_000) out.push(n);
  }
  return out;
}

const FVP_TERM = /\bfull\s+value\s+protection\b|\bfvp\b/i;
const RELEASED_TERM = /\breleased\s+value(?:\s+protection)?\b|\b60\s*¢\b|\b\.60\s*per\s*pound\b/i;
const VALUATION_CONDITIONAL_MARK = /\b(?:unless|if|provided that|only if)\b/i;

function valuationClauseSelects(clause: string, term: RegExp): boolean {
  if (!clause || !term.test(clause)) return false;
  if (FVP_TERM.test(clause) && RELEASED_TERM.test(clause) && /\bor\b/i.test(clause)) return false;
  const negated = new RegExp(
    String.raw`\b(?:not|never)\b(?:\s+\w+){0,3}\s+(?:selected|elected|chosen)\b(?:\s+\w+){0,4}\s+(?:${term.source})\b|\b(?:${term.source})\b(?:\s+\w+){0,4}\s+\b(?:not|never)\b(?:\s+\w+){0,3}\s+(?:selected|elected|chosen)\b`,
    'i'
  );
  if (negated.test(clause)) return false;

  const active = new RegExp(
    String.raw`\b(?:selects|elects|chooses|selected|elected|chose|has selected|has elected|have selected|have elected)\s+(?:the\s+)?(?:${term.source})\b`,
    'gi'
  );
  let match: RegExpExecArray | null;
  while ((match = active.exec(clause))) {
    const before = clause.slice(Math.max(0, match.index - 24), match.index);
    if (/\b(?:not|never|no|n't)\s+$/i.test(before)) continue;
    if (/\b(?:may|might|could|can|would)\b(?:\s+\w+){0,2}\s+$/i.test(before)) continue;
    return true;
  }

  const passive = new RegExp(
    String.raw`\b(?:${term.source})\b(?:\s+\([^)]*\))?\s+(?:is|was|are|were|has been|have been)\s+(?:selected|elected|chosen|in effect)\b`,
    'i'
  );
  if (passive.test(clause)) return true;

  const declared = new RegExp(
    String.raw`\b(?:valuation|coverage)\s*[:\-]\s*(?:${term.source})\b`,
    'i'
  );
  if (
    declared.test(clause) &&
    !/\b(?:optional|available|offered|may|might|could|can|would|unless|if)\b/i.test(clause)
  ) {
    return true;
  }

  const inForce = new RegExp(
    String.raw`(?:${term.source})(?:\s+[\w$.,']+){0,14}\s+(?:applies|is included|are included|included|in effect)\b`,
    'i'
  );
  const stated = clause.match(inForce);
  return stated != null && !/\b(?:not|never|may|might|could|can|would|if|unless|optional)\b/i.test(stated[0]);
}

function sentenceSelectsValuation(sentence: string, term: RegExp): boolean {
  const conditional = VALUATION_CONDITIONAL_MARK.test(sentence);
  const main = sentence.split(VALUATION_CONDITIONAL_MARK)[0] ?? '';
  if (!conditional && valuationClauseSelects(main, term)) return true;
  if (!conditional) return false;
  const inForce = new RegExp(
    String.raw`(?:${term.source})(?:\s+[\w$.,']+){0,14}\s+(?:applies|is included|are included|included|in effect)\b`,
    'i'
  );
  const stated = main.match(inForce);
  return stated != null && !/\b(?:not|never|may|might|could|can|would|if|unless|optional)\b/i.test(stated[0]);
}

/**
 * Selected valuation only. Coverage counts when the sentence states that it is
 * selected or in force. Conditional, optional, and negated wording stays unknown.
 * "Released value applies unless Full Value Protection is selected" stays released.
 */
export function readValuationChoice(text: string): ValuationType | null {
  let fullSelected = false;
  let releasedSelected = false;
  for (const sentence of sentences(text)) {
    if (sentenceSelectsValuation(sentence, FVP_TERM)) fullSelected = true;
    if (sentenceSelectsValuation(sentence, RELEASED_TERM)) releasedSelected = true;
  }
  if (fullSelected && releasedSelected) return null;
  if (fullSelected) return 'full_value';
  if (releasedSelected) return 'released';
  return null;
}

/**
 * Scan pasted estimate text for high-confidence prefills.
 */
export function parseEstimatePasteText(raw: string): PasteParseResult {
  const text = raw.replace(/\r\n/g, '\n').trim();
  const suggestions: PasteSuggestion[] = [];
  const notices: string[] = [];
  if (text.length < 20) {
    return { suggestions, notices: ['Paste more estimate text to detect terms.'] };
  }
  const lower = text.toLowerCase();

  // Estimate type
  if (
    /\bbinding\s+not[- ]?to[- ]?exceed\b|\bnot[- ]?to[- ]?exceed\b|\bnte\b/i.test(text)
  ) {
    suggestions.push({
      field: 'estimateType',
      value: 'binding_nte' satisfies EstimateType,
      note: 'Found “not-to-exceed” / NTE language',
      confidence: 'high',
    });
    notices.push('Not-to-exceed language detected');
  } else if (/\bnon[-\s]?binding\b/i.test(text)) {
    suggestions.push({
      field: 'estimateType',
      value: 'non_binding' satisfies EstimateType,
      note: 'Found “non-binding” language',
      confidence: 'high',
    });
    notices.push('Non-binding estimate language detected');
  } else if (/\bbinding\s+estimate\b|\bbinding\b(?![-\s]?not)/i.test(text) && !/\bnon[-\s]?binding\b/i.test(text)) {
    suggestions.push({
      field: 'estimateType',
      value: 'binding' satisfies EstimateType,
      note: 'Found “binding” language (confirm it is not non-binding)',
      confidence: 'medium',
    });
    notices.push('Binding language detected — please confirm');
  }

  // USDOT
  const usdotMatch =
    text.match(/(?:USDOT|U\.S\.?\s*DOT|DOT)\s*[#:]?\s*(\d{5,8})\b/i) ||
    text.match(/\bDOT\s*#?\s*(\d{5,8})\b/i);
  if (usdotMatch) {
    suggestions.push({
      field: 'usdot',
      value: usdotMatch[1],
      note: `Found USDOT ${usdotMatch[1]}`,
      confidence: 'high',
    });
    notices.push(`USDOT ${usdotMatch[1]}`);
  }

  // MC
  const mcMatch = text.match(/\bMC(?:[-\s#:]+)?(\d{3,8})\b/i);
  if (mcMatch) {
    suggestions.push({
      field: 'mcNumber',
      value: mcMatch[1],
      note: `Found MC-${mcMatch[1]}`,
      confidence: 'high',
    });
    notices.push(`MC-${mcMatch[1]}`);
  }

  // Broker language. The word "broker" is explicit. Suggestive phrases are not a verdict.
  // Negations ("we are not a broker", "our own crews") do not set a broker signal.
  const brokerHit = detectBrokerLanguage(text);
  if (brokerHit.kind === 'explicit') {
    suggestions.push({
      field: 'companyRole',
      value: 'broker' satisfies CompanyRole,
      note: 'Estimate describes the company as a broker',
      confidence: 'high',
    });
    notices.push('Broker self-description');
  } else if (brokerHit.kind === 'wording') {
    suggestions.push({
      field: 'brokerWordingPhrase',
      value: brokerHit.phrase,
      note: `Wording suggests a broker: “${brokerHit.phrase}”`,
      confidence: 'medium',
    });
    notices.push('Wording suggests a broker arranges this move');
  } else if (/\bmotor\s+carrier\b|\bhousehold\s+goods\s+carrier\b|\bour own crews\b/i.test(text)) {
    suggestions.push({
      field: 'companyRole',
      value: 'carrier' satisfies CompanyRole,
      note: 'Carrier language found',
      confidence: 'medium',
    });
  }

  // Valuation. A conditional mention is not a selected option.
  const valuation = readValuationChoice(text);
  if (valuation === 'full_value') {
    suggestions.push({
      field: 'valuation',
      value: 'full_value' satisfies ValuationType,
      note: 'Full Value Protection is selected on the estimate',
      confidence: 'high',
    });
    notices.push('Full Value Protection selected');
  } else if (valuation === 'released') {
    suggestions.push({
      field: 'valuation',
      value: 'released' satisfies ValuationType,
      note: 'Released value applies on the estimate',
      confidence: 'high',
    });
    notices.push('Released value applies');
  }

  // Subject to change / blanks
  if (
    /\bsubject\s+to\s+change\b|\bto\s+be\s+determined\b|\btbd\b|\b____+\b|\bblank\b/i.test(
      text
    )
  ) {
    suggestions.push({
      field: 'blankOrSubjectToChange',
      value: 'yes' satisfies YesNoUnsure,
      note: 'Open-ended / subject-to-change style phrasing found',
      confidence: 'medium',
    });
    notices.push('Open-ended or blank-style language');
  }

  // Rights booklet
  if (
    /\bright(?:s)?\s+and\s+responsibilities\b|\bconsumer\s+rights\b|\byour\s+rights\s+and\s+responsibilities\b/i.test(
      text
    )
  ) {
    suggestions.push({
      field: 'rightsBookletReferenced',
      value: 'yes' satisfies YesNoUnsure,
      note: 'Consumer rights materials referenced',
      confidence: 'medium',
    });
  }

  // Payment methods. Cash, Zelle, and wire outrank a card mention on the same page.
  if (/\bzelle\b|\bcash\s+app\b|\bvenmo\b/i.test(text)) {
    suggestions.push({
      field: 'paymentMethod',
      value: 'zelle' satisfies PaymentMethod,
      note: 'Zelle or instant-transfer language found',
      confidence: 'medium',
    });
    notices.push('Zelle or instant-transfer payment language');
  } else if (/\bwire\s+transfer\b|\bwiring\b|\bwire\b/i.test(text)) {
    suggestions.push({
      field: 'paymentMethod',
      value: 'wire' satisfies PaymentMethod,
      note: 'Wire transfer language found',
      confidence: 'medium',
    });
    notices.push('Wire payment language');
  } else if (/\bcash\b/i.test(text)) {
    suggestions.push({
      field: 'paymentMethod',
      value: 'cash' satisfies PaymentMethod,
      note: 'Cash payment language found',
      confidence: 'medium',
    });
    notices.push('Cash payment language');
  } else if (/\bcredit\s+card\b|\bdebit\s+card\b|\bvisa\b|\bmastercard\b/i.test(text)) {
    suggestions.push({
      field: 'paymentMethod',
      value: 'card' satisfies PaymentMethod,
      note: 'Card payment language found',
      confidence: 'medium',
    });
  }

  // Packing / shuttle / storage
  if (/\bpacking\s+included\b|\bfull\s+packing\b|\bwe\s+pack\b/i.test(text)) {
    suggestions.push({
      field: 'packingIncluded',
      value: 'yes',
      note: 'Packing-included language found',
      confidence: 'medium',
    });
  } else if (/\bcustomer\s+pack\b|\bself[-\s]?pack\b|\bpacking\s+not\s+included\b/i.test(text)) {
    suggestions.push({
      field: 'packingIncluded',
      value: 'no',
      note: 'Self-pack / packing not included language found',
      confidence: 'medium',
    });
  }
  if (/\bshuttle\b/i.test(text)) {
    suggestions.push({
      field: 'shuttleMentioned',
      value: 'yes',
      note: 'Shuttle wording found',
      confidence: 'medium',
    });
    if (shuttleIsExtra(text)) {
      suggestions.push({
        field: 'shuttleExcluded',
        value: 'yes' satisfies YesNoUnsure,
        note: 'Shuttle service is not in the total',
        confidence: 'high',
      });
      notices.push('Shuttle service is not in the total');
    }
  }
  if (/\bstorage\b|\bSIT\b|\bstorage[-\s]?in[-\s]?transit\b/i.test(text)) {
    suggestions.push({
      field: 'storageMentioned',
      value: 'yes',
      note: 'Storage wording found',
      confidence: 'medium',
    });
  }

  const amount = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;
  const readNumber = (match: RegExpMatchArray | null): number | null => {
    const raw = match?.[1] ?? match?.[2];
    if (!raw) return null;
    const n = Number(raw.replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  };

  // Cubic feet — commas and a "Volume:" label both count.
  const cuFt = readNumber(
    text.match(
      new RegExp(
        `(?:estimated\\s+)?(?:volume|cubic\\s+feet|cu\\.?\\s*ft\\.?)\\s*(?:of|:)?\\s*${amount}|${amount}\\s*(?:cubic\\s+feet|cu\\.?\\s*ft\\.?|cf)\\b`,
        'i'
      )
    )
  );
  if (cuFt != null && cuFt >= 50 && cuFt <= 50_000) {
    suggestions.push({
      field: 'estimateCubicFeet',
      value: String(cuFt),
      note: `Found ~${cuFt.toLocaleString('en-US')} cubic feet wording`,
      confidence: 'high',
    });
    notices.push(`Possible volume ${cuFt.toLocaleString('en-US')} cu. ft.`);
  }

  // Weight (lbs) — "8,400 pounds" and "8400 lbs" both count.
  const weight = readNumber(
    text.match(
      new RegExp(
        `(?:estimated\\s+)?(?:weight|net\\s+weight)\\s*(?:of|:)?\\s*${amount}|${amount}\\s*(?:pounds|lbs?\\.?)\\b`,
        'i'
      )
    )
  );
  if (weight != null && weight >= 200 && weight <= 100_000) {
    suggestions.push({
      field: 'estimateWeightLbs',
      value: String(weight),
      note: `Found ~${weight.toLocaleString('en-US')} lbs wording`,
      confidence: 'high',
    });
    notices.push(`Possible weight ${weight.toLocaleString('en-US')} lbs`);
  }

  // Estimated total first, so a percent deposit can be turned into dollars.
  const totalLine = text.match(
    new RegExp(
      `(?:estimated?\\s+total|total\\s+estimated?\\s+charges|estimate\\s+total|grand\\s+total|total\\s+charges)\\s*(?:of|:)?\\s*\\$?\\s*${amount}`,
      'i'
    )
  );
  let totalAmount = readNumber(totalLine);
  if (totalAmount != null && totalAmount >= 100) {
    suggestions.push({
      field: 'estimatedTotal',
      value: String(totalAmount),
      note: `Total near estimate wording: $${totalAmount.toLocaleString('en-US')}`,
      confidence: 'medium',
    });
    notices.push(`Possible estimate total $${totalAmount.toLocaleString('en-US')}`);
  } else {
    totalAmount = null;
    const monies = moneyCandidates(text).sort((a, b) => b - a);
    if (monies[0] && monies[0] >= 500) {
      totalAmount = monies[0];
      suggestions.push({
        field: 'estimatedTotal',
        value: String(monies[0]),
        note: `Largest dollar amount in text (unlabeled): $${monies[0].toLocaleString('en-US')} — confirm`,
        confidence: 'medium',
      });
      notices.push(`Largest $ amount $${monies[0].toLocaleString('en-US')} (confirm as total)`);
    }
  }

  // Deposit dollars, or a stated percent of the total.
  const depositLine = text.match(
    new RegExp(
      `deposit(?:\\s+amount)?\\s*(?:of|:)?\\s*\\$?\\s*${amount}`,
      'i'
    )
  );
  const depositPctMatch =
    text.match(/deposit[^%\n]{0,48}(\d{1,2}(?:\.\d+)?)\s*%/i) ||
    text.match(/(\d{1,2}(?:\.\d+)?)\s*%[^.\n]{0,32}deposit/i);
  const depositPct = depositPctMatch ? Number(depositPctMatch[1]) : null;
  let depositAmount = readNumber(depositLine);
  // "Deposit 40%" captures 40 as dollars. A percent of the total is the amount.
  if (
    depositPct != null &&
    depositPct > 0 &&
    depositPct <= 100 &&
    totalAmount != null &&
    (depositAmount == null || depositAmount <= 100)
  ) {
    depositAmount = Math.round(totalAmount * depositPct) / 100;
  }
  if (depositAmount != null && depositAmount >= 25) {
    const pctNote =
      depositPct != null && depositPct > 0 && depositPct <= 100
        ? ` (${depositPct}%)`
        : '';
    suggestions.push({
      field: 'depositAmount',
      value: String(depositAmount),
      note: `Deposit amount near “deposit” wording: $${depositAmount.toLocaleString('en-US')}${pctNote}`,
      confidence: 'medium',
    });
    notices.push(`Possible deposit $${depositAmount.toLocaleString('en-US')}`);
  }

  const moveScope = parseMoveScope(text);
  if (moveScope !== 'unknown') {
    suggestions.push({
      field: 'moveScope',
      value: moveScope,
      note:
        moveScope === 'interstate'
          ? 'Origin and destination are in different states'
          : 'Origin and destination are in the same state',
      confidence: 'high',
    });
  }

  if (surveyIsWaived(text)) {
    suggestions.push({
      field: 'surveyWaived',
      value: 'yes' satisfies YesNoUnsure,
      note: 'Shipper waives a physical survey',
      confidence: 'high',
    });
    notices.push('Physical survey waiver');
  }

  const partialInventory = inventoryIsPartial(text);
  if (partialInventory) {
    suggestions.push({
      field: 'partialInventory',
      value: 'yes' satisfies YesNoUnsure,
      note: 'The inventory covers only some rooms',
      confidence: 'high',
    });
    notices.push('Inventory covers only some rooms');
  } else if (inventoryIsMissing(text)) {
    suggestions.push({
      field: 'itemizedInventoryMissing',
      value: 'yes' satisfies YesNoUnsure,
      note: 'No itemized inventory is attached',
      confidence: 'high',
    });
    suggestions.push({
      field: 'inventoryDetail',
      value: 'little_or_none',
      note: 'No itemized inventory is attached',
      confidence: 'high',
    });
    notices.push('Itemized inventory is not attached');
  }

  const depositText = normalizeRefundWording(text);
  const nonRefundableDays = nonRefundableWindowDays(depositText);
  if (nonRefundableDays) {
    suggestions.push({
      field: 'depositNonRefundableWithinDays',
      value: nonRefundableDays,
      note: `Deposit is non-refundable within ${nonRefundableDays} days of the move date`,
      confidence: 'high',
    });
    suggestions.push({
      field: 'depositNonRefundable',
      value: 'yes' satisfies YesNoUnsure,
      note: 'Deposit is non-refundable',
      confidence: 'high',
    });
    notices.push(`Non-refundable within ${nonRefundableDays} days`);
  } else if (depositMarkedNonRefundable(depositText)) {
    suggestions.push({
      field: 'depositNonRefundable',
      value: 'yes' satisfies YesNoUnsure,
      note: 'Deposit is non-refundable',
      confidence: 'high',
    });
    notices.push('Deposit is non-refundable');
  }

  const serviceWindow = text.match(
    /(?:delivery|pickup)\s+(?:window|spread)\s*[:\-]?\s*[^.\n]{0,48}/i
  );
  if (serviceWindow) {
    const opener = serviceWindow[0].match(
      /^(?:delivery|pickup)\s+(?:window|spread)\s*[:\-]?\s*/i
    );
    const head = opener?.[0].length ?? 0;
    const rest = serviceWindow[0].slice(head);
    const cut = indexOfFieldLabel(rest);
    const phrase = `${serviceWindow[0].slice(0, head)}${cut >= 0 ? rest.slice(0, cut) : rest}`
      .replace(/\s+/g, ' ')
      .trim();
    suggestions.push({
      field: 'serviceWindowPhrase',
      value: phrase,
      note: 'Pickup or delivery window found',
      confidence: 'medium',
    });
  }

  if (
    /\b(?:long carry|stairs|shuttle|packing materials)\b[^.]{0,60}\b(?:extra|may apply|billed)\b/i.test(
      text
    ) ||
    /\b(?:extra|additional)\s+(?:charges|fees)\b/i.test(text)
  ) {
    suggestions.push({
      field: 'extraFeesNoted',
      value: 'yes' satisfies YesNoUnsure,
      note: 'Extra fees are named on the estimate',
      confidence: 'medium',
    });
  }

  // Company name — one line containing Moving, Movers, Van Lines, Relocation, or Transport.
  // The name stops at the line end so the next sentence is not treated as the company.
  const companyLine = text.match(
    /(?:^|\n)[ \t]*([A-Z][A-Za-z0-9&.'\-]*(?:[ \t]+[A-Za-z0-9&.'\-]+){0,6}[ \t]+(?:Moving|Movers|Van[ \t]+Lines|Relocation|Transport)(?:[ \t]+(?:Services|Service|Company|Co|LLC|Inc|Lines|Group|Corp|Ltd)\.?){0,3})/
  );
  if (companyLine) {
    const name = companyLine[1].replace(/\s+/g, ' ').trim().slice(0, 80);
    if (name.length >= 4) {
      suggestions.push({
        field: 'companyName',
        value: name,
        note: 'Possible company name line',
        confidence: 'medium',
      });
      notices.push(`Possible company: ${name}`);
    }
  }

  // Deduplicate by field — keep highest confidence
  const byField = new Map<string, PasteSuggestion>();
  for (const s of suggestions) {
    const prev = byField.get(s.field);
    if (!prev || (prev.confidence === 'medium' && s.confidence === 'high')) {
      byField.set(s.field, s);
    }
  }

  return {
    suggestions: [...byField.values()],
    notices: [...new Set(notices)].slice(0, 12),
  };
}

/** Apply suggestions onto answers (only fills empty / default-ish fields unless force). */
export function applyPasteSuggestions(
  answers: QuoteCheckAnswers,
  suggestions: PasteSuggestion[],
  opts?: { force?: boolean }
): {
  next: AnswersWithClauses;
  applied: PasteSuggestion[];
  sources: Partial<Record<keyof AnswersWithClauses, string>>;
} {
  const next: AnswersWithClauses = { ...answers };
  const applied: PasteSuggestion[] = [];
  const sources: Partial<Record<keyof AnswersWithClauses, string>> = {};
  const force = opts?.force === true;

  for (const s of suggestions) {
    if (s.confidence === 'medium' && !force && s.field === 'estimatedTotal') {
      // still apply medium for totals with note — user confirms in UI
    }
    const current = next[s.field];
    const isEmptyString = typeof current === 'string' && current.trim() === '';
    const isDefaultEnum =
      current === undefined ||
      current === 'not_sure' ||
      current === 'unclear' ||
      current === 'none' ||
      current === 'unknown';
    if (!force && !isEmptyString && !isDefaultEnum) continue;

    Object.assign(next, { [s.field]: s.value });
    applied.push(s);
    sources[s.field] = s.note;
  }

  return { next, applied, sources };
}

/**
 * Answers the primary Analyze action should score.
 * Pasted text fills empty fields. A separate Scan click is not required.
 */
export function resolveAnswersForAnalysis(
  answers: QuoteCheckAnswers,
  pasteText: string
): {
  answers: AnswersWithClauses;
  notices: string[];
  sources: Partial<Record<keyof AnswersWithClauses, string>>;
  consumedPaste: boolean;
} {
  const trimmed = pasteText.trim();
  if (trimmed.length < 20) {
    return { answers, notices: [], sources: {}, consumedPaste: false };
  }
  const parsed = parseEstimatePasteText(trimmed);
  const applied = applyPasteSuggestions(answers, parsed.suggestions);
  return {
    answers: applied.next,
    notices: parsed.notices,
    sources: applied.sources,
    consumedPaste: true,
  };
}
