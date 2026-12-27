import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  extractTextFromPdfBinary,
  preserveExtractedLineBreaks,
} from './extract-upload';
import { parseMoveScope, resolveAnswersForAnalysis } from './paste-parse';
import { evaluateQuoteCheck } from './rules';
import { DEFAULT_ANSWERS } from './types';

const PREAMBLE =
  'Binding estimate. Estimated total: $4,000. Volume: 800 cubic feet. USDOT 3999999.';

const ADDRESS_2 = [
  'Origin: 123 Main Street',
  'Address 2: Boca Raton, FL 33431',
  'Destination: Boca Raton, FL 33431',
];
const CUSTOMER_ID = [
  'Origin: Hoboken NJ 07030',
  'Customer ID: Boise, ID 83702',
  'Destination: Newark, NJ 07102',
];

function lined(lines: string[]): string {
  return lines.join('\n');
}

function flat(lines: string[]): string {
  return lines.join(' ');
}

function pdfChunks(lines: string[]): ArrayBuffer {
  const body = lines.map((line) => `(${line}) Tj\n`).join('');
  const bytes = new TextEncoder().encode(body);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function channels(text: string): string[] {
  return [
    text,
    extractTextFromPdfBinary(pdfChunks([text])),
    preserveExtractedLineBreaks(text),
  ];
}

function analyze(text: string) {
  const resolved = resolveAnswersForAnalysis(DEFAULT_ANSWERS, `${PREAMBLE} ${text}`);
  const report = evaluateQuoteCheck(resolved.answers, { useUserInventory: false });
  return { resolved, report };
}

function assertWindow(text: string, days: string) {
  for (const form of channels(text)) {
    const checked = analyze(form);
    assert.equal(checked.resolved.answers.depositNonRefundable, 'yes');
    assert.equal(checked.resolved.answers.depositNonRefundableWithinDays, days);
    assert.equal(
      checked.report.findings.find((item) => item.id === 'dep-nonrefundable-window')?.title,
      `Deposit is non-refundable within ${days} days of the move date`
    );
  }
}

function assertNonRefundable(text: string) {
  for (const form of channels(text)) {
    const checked = analyze(form);
    assert.equal(checked.resolved.answers.depositNonRefundable, 'yes');
    assert.equal(checked.resolved.answers.depositNonRefundableWithinDays, '');
    assert.equal(
      checked.report.findings.find((item) => item.id === 'dep-nonrefundable')?.title,
      'Deposit is non-refundable'
    );
    assert.equal(
      checked.report.findings.some((item) => item.id === 'dep-nonrefundable-window'),
      false
    );
  }
}

function assertDepositUnstated(text: string) {
  for (const form of channels(text)) {
    const checked = analyze(form);
    assert.equal(checked.resolved.answers.depositNonRefundable, 'not_sure');
    assert.equal(checked.resolved.answers.depositNonRefundableWithinDays, '');
    assert.equal(checked.resolved.sources.depositNonRefundable, undefined);
    assert.equal(checked.report.findings.some((item) => item.id === 'dep-nonrefundable'), false);
    assert.equal(
      checked.report.findings.some((item) => item.id === 'dep-nonrefundable-window'),
      false
    );
  }
}

test('deposit terms keep their window across paste, PDF, and image text', () => {
  assertWindow('Deposit: $300.00 non-refundable within 7 days', '7');
  assertWindow('Deposit: $400.00 is non-refundable within 14 days.', '14');
  assertWindow(
    'Deposit: $300 non-refundable within 7 days and cancellation fee applies',
    '7'
  );
  assertNonRefundable('A non-refundable $300 deposit is required');
  assertNonRefundable('Deposit is non-refundable Total: $4,000');
  assertNonRefundable('Deposit: $300 non-refundable and no cancellation fee');
});

test('another fee or service does not make the deposit non-refundable', () => {
  for (const text of [
    'Deposit: $300 refundable Cancellation fee is non-refundable',
    'Deposit: $300 Cancellation fees are non-refundable',
    'Deposit: $300 Storage fees are non-refundable',
    'Deposit: $300 Storage is non-refundable',
  ]) {
    assertDepositUnstated(text);
  }
});

test('Address 2 and Customer ID still end the previous address field', () => {
  for (const text of [lined(ADDRESS_2), flat(ADDRESS_2), preserveExtractedLineBreaks(lined(ADDRESS_2))]) {
    assert.equal(parseMoveScope(text), 'unknown');
  }
  assert.equal(parseMoveScope(extractTextFromPdfBinary(pdfChunks(ADDRESS_2))), 'unknown');
  for (const text of [
    lined(CUSTOMER_ID),
    flat(CUSTOMER_ID),
    preserveExtractedLineBreaks(lined(CUSTOMER_ID)),
  ]) {
    assert.equal(parseMoveScope(text), 'intrastate');
  }
  assert.equal(parseMoveScope(extractTextFromPdfBinary(pdfChunks(CUSTOMER_ID))), 'intrastate');
});
