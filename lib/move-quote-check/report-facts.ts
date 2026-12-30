/**
 * Opening facts for Quote Check. Extracted values stay separate from blanks.
 * Line items are not imported into the calculator, so this module does not
 * build an inventory handoff.
 */
import { formatUsd } from '@/lib/move-quote-check/format-money';
import { parseEstimatePasteText } from '@/lib/move-quote-check/paste-parse';
import type { QuoteCheckAnswers } from '@/lib/move-quote-check/types';

export type DocumentRead = 'readable' | 'incomplete' | 'unreadable' | 'manual';
export type FactStatus = 'extracted' | 'entered' | 'missing';
export type ReportTone = 'blocked' | 'partial' | 'normal';

export type EstimateFact = {
  id:
    | 'company'
    | 'total'
    | 'deposit'
    | 'cubicFeet'
    | 'weight'
    | 'inventory'
    | 'estimateType'
    | 'payment';
  label: string;
  value: string;
  status: FactStatus;
};

const COMMERCIAL_FIELDS = new Set([
  'companyName',
  'estimatedTotal',
  'depositAmount',
  'estimateCubicFeet',
  'estimateWeightLbs',
  'estimateType',
  'paymentMethod',
  'inventoryDetail',
]);

const SIGNATURE_NOISE =
  /\b(customer|shipper|carrier|company)?\s*(signature|signed|sign here|print name|printed name)\b|\bdate\b|_{3,}|-{3,}/gi;

export function assessEstimateDocument(text: string): {
  read: Exclude<DocumentRead, 'manual'>;
  reason: string;
} {
  const trimmed = text.replace(/\r\n/g, '\n').trim();
  if (trimmed.length < 20) {
    return {
      read: 'unreadable',
      reason: 'The file or paste does not contain enough estimate text.',
    };
  }
  const commercial = parseEstimatePasteText(trimmed).suggestions.filter((item) =>
    COMMERCIAL_FIELDS.has(item.field)
  );
  const withoutSignature = trimmed.replace(SIGNATURE_NOISE, ' ').replace(/\s+/g, ' ').trim();
  if (commercial.length === 0 && withoutSignature.length < 40) {
    return {
      read: 'unreadable',
      reason: 'Only a signature or other non-estimate text was read.',
    };
  }
  if (commercial.length === 0) {
    return {
      read: 'unreadable',
      reason: 'No company, price, volume, estimate type, or payment terms were read.',
    };
  }
  const fields = new Set(commercial.map((item) => item.field));
  const groups = [
    fields.has('companyName'),
    fields.has('estimatedTotal'),
    fields.has('depositAmount'),
    fields.has('estimateCubicFeet') || fields.has('estimateWeightLbs'),
    fields.has('estimateType'),
    fields.has('paymentMethod'),
  ].filter(Boolean).length;
  if (groups >= 3) {
    return { read: 'readable', reason: 'Several estimate terms were read from the text.' };
  }
  return {
    read: 'incomplete',
    reason: 'Only some estimate terms were read. Blank fields were not filled in.',
  };
}

function money(raw: string): number | null {
  const cleaned = String(raw).replace(/[,$]/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function statusFor(extracted: boolean, present: boolean): FactStatus {
  if (!present) return 'missing';
  return extracted ? 'extracted' : 'entered';
}

function estimateTypeValue(value: QuoteCheckAnswers['estimateType']): string {
  switch (value) {
    case 'binding':
      return 'Binding';
    case 'non_binding':
      return 'Non-binding';
    case 'binding_nte':
      return 'Binding not-to-exceed';
    default:
      return 'Not read';
  }
}

function inventoryValue(answers: QuoteCheckAnswers): string {
  if (answers.itemizedInventoryMissing === 'yes' || answers.inventoryDetail === 'little_or_none') {
    return answers.inventoryDetail === 'itemized'
      ? 'Itemized list'
      : 'Little or no itemized inventory';
  }
  switch (answers.inventoryDetail) {
    case 'itemized':
      return 'Itemized list';
    case 'room_or_volume':
      return 'Room or volume only';
    case 'little_or_none':
      return 'Little or no itemized inventory';
    default:
      return 'Not read';
  }
}

function paymentValue(answers: QuoteCheckAnswers): string {
  const method =
    answers.paymentMethod === 'card'
      ? 'Card'
      : answers.paymentMethod === 'check'
        ? 'Check'
        : answers.paymentMethod === 'cash'
          ? 'Cash'
          : answers.paymentMethod === 'wire'
            ? 'Wire'
            : answers.paymentMethod === 'zelle'
              ? 'Zelle or instant transfer'
              : answers.paymentMethod === 'other'
                ? 'Other method'
                : '';
  const timing =
    answers.depositTiming === 'before_load'
      ? 'due before loading'
      : answers.depositTiming === 'at_booking'
        ? 'due at booking'
        : answers.depositTiming === 'at_delivery'
          ? 'due at delivery'
          : answers.depositTiming === 'none'
            ? 'no deposit stated'
            : '';
  return [method, timing].filter(Boolean).join(', ');
}

function knownCommercialCount(answers: QuoteCheckAnswers): number {
  return [
    answers.companyName.trim(),
    answers.estimatedTotal.trim(),
    answers.depositAmount.trim(),
    answers.estimateCubicFeet.trim() || answers.estimateWeightLbs.trim(),
    answers.estimateType !== 'not_sure' ? answers.estimateType : '',
    answers.paymentMethod !== 'not_sure' ? answers.paymentMethod : '',
  ].filter(Boolean).length;
}

export function quoteReportTone(
  read: DocumentRead | undefined,
  answers: QuoteCheckAnswers
): ReportTone {
  if (!read || read === 'manual' || read === 'readable') return 'normal';
  const known = knownCommercialCount(answers);
  if (read === 'unreadable' && known < 2) return 'blocked';
  if (known < 3) return 'partial';
  return 'normal';
}

export function applyDocumentTone(
  headline: string,
  body: string,
  read: DocumentRead | undefined,
  answers: QuoteCheckAnswers
): { summaryHeadline: string; summaryBody: string } {
  const tone = quoteReportTone(read, answers);
  if (tone === 'blocked') {
    return {
      summaryHeadline: 'This document did not produce a readable estimate',
      summaryBody:
        'A signature page or a file without estimate text is not a complete quote. Blank fields below were not read and were not filled in. This is not a review of the mover and not a reason to pay a deposit.',
    };
  }
  if (tone === 'partial' && /relatively complete/i.test(headline)) {
    return {
      summaryHeadline: 'Only part of this estimate could be read',
      summaryBody:
        'Some terms were read and the rest are marked not read. Ask the company to put the missing price, deposit, inventory, and payment terms in writing before you pay a deposit.',
    };
  }
  return { summaryHeadline: headline, summaryBody: body };
}

export function buildEstimateFacts(
  answers: QuoteCheckAnswers,
  sources: Partial<Record<keyof QuoteCheckAnswers, string>>
): EstimateFact[] {
  const total = money(answers.estimatedTotal);
  const deposit = money(answers.depositAmount);
  const depositText =
    deposit == null
      ? 'Not read'
      : total != null && total > 0
        ? `${formatUsd(deposit)} (${Math.round((deposit / total) * 100)}% of the total)`
        : formatUsd(deposit);
  const cubic = Number(answers.estimateCubicFeet.replace(/,/g, ''));
  const weight = Number(answers.estimateWeightLbs.replace(/,/g, ''));
  const payment = paymentValue(answers);
  const inventory = inventoryValue(answers);
  const rows: Array<Omit<EstimateFact, 'status'> & { present: boolean; extracted: boolean }> = [
    {
      id: 'company',
      label: 'Company',
      value: answers.companyName.trim() || 'Not read',
      present: Boolean(answers.companyName.trim()),
      extracted: Boolean(sources.companyName),
    },
    {
      id: 'total',
      label: 'Total price',
      value: total == null ? 'Not read' : formatUsd(total),
      present: total != null,
      extracted: Boolean(sources.estimatedTotal),
    },
    {
      id: 'deposit',
      label: 'Deposit',
      value: depositText,
      present: deposit != null,
      extracted: Boolean(sources.depositAmount),
    },
    {
      id: 'cubicFeet',
      label: 'Estimated cubic feet',
      value: Number.isFinite(cubic) && cubic > 0 ? `${Math.round(cubic).toLocaleString('en-US')} cu. ft.` : 'Not read',
      present: Number.isFinite(cubic) && cubic > 0,
      extracted: Boolean(sources.estimateCubicFeet),
    },
    {
      id: 'weight',
      label: 'Estimated weight',
      value: Number.isFinite(weight) && weight > 0 ? `${Math.round(weight).toLocaleString('en-US')} lb` : 'Not read',
      present: Number.isFinite(weight) && weight > 0,
      extracted: Boolean(sources.estimateWeightLbs),
    },
    {
      id: 'inventory',
      label: 'Inventory',
      value: inventory,
      present: inventory !== 'Not read',
      extracted: Boolean(sources.inventoryDetail || sources.itemizedInventoryMissing),
    },
    {
      id: 'estimateType',
      label: 'Estimate type',
      value: estimateTypeValue(answers.estimateType),
      present: answers.estimateType !== 'not_sure',
      extracted: Boolean(sources.estimateType),
    },
    {
      id: 'payment',
      label: 'Payment terms',
      value: payment || 'Not read',
      present: Boolean(payment),
      extracted: Boolean(sources.paymentMethod || sources.depositTiming),
    },
  ];
  return rows.map(({ present, extracted, ...row }) => ({
    ...row,
    status: statusFor(extracted, present),
  }));
}
