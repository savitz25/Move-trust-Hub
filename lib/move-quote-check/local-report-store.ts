/**
 * Compact quote-check summary returned to the plan save, plus this tab's draft.
 * The old unlabelled localStorage copy is no longer written.
 * Does not store raw pasted estimate text.
 */

import type { QuoteCheckAnswers } from '@/lib/move-quote-check/types';
import { QUOTE_CHECK_COMPARE_SUMMARIES_KEY } from '@/lib/move-quote-check/compare-save';

export type QuoteCheckSavedSummary = {
  id: string;
  savedAt: string;
  estimateType: string;
  estimateTypeLabel: string;
  summaryHeadline: string;
  findingIds: string[];
  findingTitles: string[];
  usdot?: string;
  companyName?: string;
  estimatedTotal?: string;
  depositAmount?: string;
  matchedProfileSlug?: string;
  toolPath: string;
};

const KEY = 'mth-quote-check-summaries-v1';
export const QUOTE_CHECK_DRAFT_KEY = 'mth-quote-check-draft-v1';
export const QUOTE_CHECK_DRAFT_CLEARED_EVENT = 'mth-quote-check-draft-cleared';

function read(): QuoteCheckSavedSummary[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is QuoteCheckSavedSummary =>
        Boolean(r && typeof r === 'object' && typeof (r as QuoteCheckSavedSummary).id === 'string')
    );
  } catch {
    return [];
  }
}

/** These copies have no account label. Nothing reads them. Drop leftovers and do not write new ones. */
export function removeUnusedQuoteCheckCopies(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(QUOTE_CHECK_COMPARE_SUMMARIES_KEY);
  } catch {
    /* private mode */
  }
}

export function listQuoteCheckSummaries(): QuoteCheckSavedSummary[] {
  return read().sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export function saveQuoteCheckSummary(
  input: Omit<QuoteCheckSavedSummary, 'id' | 'savedAt' | 'toolPath'> & {
    toolPath?: string;
  }
): QuoteCheckSavedSummary {
  const row: QuoteCheckSavedSummary = {
    ...input,
    id: `qc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    savedAt: new Date().toISOString(),
    toolPath: input.toolPath ?? '/tools/move-quote-check',
  };
  removeUnusedQuoteCheckCopies();
  return row;
}

export function clearQuoteCheckSummaries(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export type QuoteCheckDraft = {
  step: string;
  answers: QuoteCheckAnswers;
  /** How much of the pasted or uploaded file could be read. Raw text is not stored. */
  documentRead?: 'readable' | 'incomplete' | 'unreadable' | 'manual';
};

/** This tab only. Answers, not the raw paste. */
export function saveQuoteCheckDraft(draft: QuoteCheckDraft): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(QUOTE_CHECK_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* ignore */
  }
}

export function loadQuoteCheckDraft(): QuoteCheckDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(QUOTE_CHECK_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<QuoteCheckDraft>;
    if (!parsed?.answers || typeof parsed.step !== 'string') return null;
    const documentRead =
      parsed.documentRead === 'readable' ||
      parsed.documentRead === 'incomplete' ||
      parsed.documentRead === 'unreadable' ||
      parsed.documentRead === 'manual'
        ? parsed.documentRead
        : undefined;
    return {
      step: parsed.step,
      answers: parsed.answers,
      ...(documentRead ? { documentRead } : {}),
    };
  } catch {
    return null;
  }
}

/** Sign-out and account switch. The open Quote Check screen listens and clears itself. */
export function clearQuoteCheckDraft(): void {
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(QUOTE_CHECK_DRAFT_KEY);
    } catch {
      /* ignore */
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new Event(QUOTE_CHECK_DRAFT_CLEARED_EVENT));
    } catch {
      /* ignore */
    }
  }
}
