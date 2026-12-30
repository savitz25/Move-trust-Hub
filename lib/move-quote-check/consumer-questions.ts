/**
 * The five consumer questions Quote Check answers.
 * Shared by the rules engine and the server-rendered landing copy.
 */

import type { QuoteCheckFinding, QuoteCheckSectionId } from '@/lib/move-quote-check/types';

export const CONSUMER_QUESTIONS: {
  id: QuoteCheckSectionId;
  question: string;
  inspects: string;
}[] = [
  {
    id: 'legitimate',
    question: 'Is this company legitimate?',
    inspects:
      'Identity, active or inactive authority, carrier or broker role, and complaint history from the public FMCSA record.',
  },
  {
    id: 'price',
    question: 'Am I getting a reasonable price?',
    inspects:
      'Price per cubic foot, which services the written total includes, and the most due at delivery when a federal or state rule applies.',
  },
  {
    id: 'agreeing',
    question: 'What am I agreeing to?',
    inspects:
      'Deposit amount and percent, cancellation and refund terms, valuation, the delivery window, and extra fees.',
  },
  {
    id: 'increase',
    question: 'What could cause my price to increase?',
    inspects:
      'Non-binding terms, a waived survey, a missing itemized inventory, excluded services, and weight or volume changes.',
  },
  {
    id: 'next',
    question: 'What should I do next?',
    inspects: 'A checklist of questions and actions to finish before you book or pay a deposit.',
  },
];

export const QUOTE_CHECK_FAQ: { question: string; answer: string }[] = [
  {
    question: 'Does this tool decide if a mover is legitimate?',
    answer:
      'No decision is made. Quote Check reads identity, authority, carrier or broker role, and complaint history from a public FMCSA record matched by exact USDOT or MC. If those numbers do not match a record, it says “No verified FMCSA match on file.”',
  },
  {
    question: 'Does it score the price?',
    answer:
      'It divides the written total by the cubic feet on the estimate and lists what that total includes. It does not compare the result to a market average or assign a price score.',
  },
  {
    question: 'When does the federal 110% rule apply?',
    answer:
      'The 110% delivery limit in 49 CFR Part 375 applies to an interstate non-binding household-goods move. A same-state move follows that state’s tariff or rules instead. Quote Check does not apply the federal figure unless the estimate shows an interstate move.',
  },
  {
    question: 'Is my estimate stored or sent anywhere?',
    answer:
      'The check runs in your browser. Raw estimate text is not saved to My Move and is not sent to a new server. The only server lookup is an exact USDOT or MC match against the public directory.',
  },
  {
    question: 'What should I do before I pay a deposit?',
    answer:
      'Confirm the USDOT, ask who will haul the goods, get the refund window in writing, and ask for an itemized inventory if the estimate does not include one.',
  },
];

export function questionIdForFinding(
  finding: Pick<QuoteCheckFinding, 'id' | 'family'>
): QuoteCheckSectionId {
  if (finding.family === 'identity' || finding.id === 'id-fmcsa-record') return 'legitimate';
  if (
    finding.id === 'price-per-cuft' ||
    finding.id === 'price-scope' ||
    finding.id === 'est-110-context' ||
    finding.id === 'est-state-rules' ||
    finding.id.startsWith('vol-')
  ) {
    return 'price';
  }
  if (
    finding.family === 'deposit' ||
    finding.family === 'valuation' ||
    finding.family === 'completeness'
  ) {
    return 'agreeing';
  }
  return 'increase';
}
