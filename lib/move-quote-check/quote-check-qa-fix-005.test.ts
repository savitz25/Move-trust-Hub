import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  extractTextFromPdfBinary,
  preserveExtractedLineBreaks,
} from './extract-upload';
import { parseMoveScope, resolveAnswersForAnalysis } from './paste-parse';
import { evaluateQuoteCheck } from './rules';
import { DEFAULT_ANSWERS } from './types';

const ADDRESS_2_LINES = [
  'Origin: 123 Main Street',
  'Address 2: Boca Raton, FL 33431',
  'Destination: Boca Raton, FL 33431',
];
const CUSTOMER_ID_LINES = [
  'Origin: Hoboken NJ 07030',
  'Customer ID: Boise, ID 83702',
  'Destination: Newark, NJ 07102',
];
const FLORIDA_DELIVERY = 'Pickup: Boca Raton Florida Delivery: Hoboken, NJ 07030';
const STREET_APT_CITY =
  'Origin: 123 Main Street\nApt 4B\nHoboken, NJ 07030\nDestination: Miami, FL 33101';
const CANCELLATION_FEE =
  'Deposit: $300 refundable Cancellation fee is non-refundable';
const AMBIGUOUS_FEE = 'Deposit: $300 Cancellation fee is non-refundable';
const GENUINE_DEPOSIT = 'Deposit: $300 non-refundable';
const PREAMBLE =
  'Binding estimate. Estimated total: $4,000. Volume: 800 cubic feet. USDOT 3999999.';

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

function pdfWithBreaks(text: string): ArrayBuffer {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
  const bytes = new TextEncoder().encode(`(${escaped}) Tj\n`);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function analyze(text: string) {
  const resolved = resolveAnswersForAnalysis(DEFAULT_ANSWERS, text);
  const report = evaluateQuoteCheck(resolved.answers, { useUserInventory: false });
  return { resolved, report };
}

function assertUnknownAddress(text: string) {
  assert.equal(parseMoveScope(text), 'unknown');
  const checked = analyze(`${PREAMBLE}\n${text}`);
  assert.equal(checked.resolved.answers.moveScope, 'unknown');
}

function assertSameState(text: string) {
  assert.equal(parseMoveScope(text), 'intrastate');
  const checked = analyze(`${PREAMBLE}\n${text}`);
  assert.equal(checked.resolved.answers.moveScope, 'intrastate');
}

function assertInterstate(text: string) {
  assert.equal(parseMoveScope(text), 'interstate');
}

function assertDepositUnstated(text: string) {
  const checked = analyze(`${PREAMBLE} ${text}`);
  assert.equal(checked.resolved.answers.depositNonRefundable, 'not_sure');
  assert.equal(checked.resolved.answers.depositNonRefundableWithinDays, '');
  assert.equal(checked.resolved.sources.depositNonRefundable, undefined);
  assert.equal(checked.report.findings.some((item) => item.id === 'dep-nonrefundable'), false);
  assert.equal(
    checked.report.findings.some((item) => item.id === 'dep-nonrefundable-window'),
    false
  );
}

function assertDepositNonRefundable(text: string) {
  const checked = analyze(`${PREAMBLE} ${text}`);
  assert.equal(checked.resolved.answers.depositNonRefundable, 'yes');
  assert.equal(checked.resolved.answers.depositNonRefundableWithinDays, '');
  assert.equal(checked.resolved.sources.depositNonRefundable, 'Deposit is non-refundable');
  assert.equal(
    checked.report.findings.find((item) => item.id === 'dep-nonrefundable')?.title,
    'Deposit is non-refundable'
  );
}

test('a numbered address label and a state-code label end the previous field', () => {
  for (const text of [
    lined(ADDRESS_2_LINES),
    flat(ADDRESS_2_LINES),
    extractTextFromPdfBinary(pdfChunks(ADDRESS_2_LINES)),
    extractTextFromPdfBinary(pdfWithBreaks(lined(ADDRESS_2_LINES))),
    preserveExtractedLineBreaks(lined(ADDRESS_2_LINES)),
    preserveExtractedLineBreaks(flat(ADDRESS_2_LINES)),
  ]) {
    assertUnknownAddress(text);
  }

  for (const text of [
    lined(CUSTOMER_ID_LINES),
    flat(CUSTOMER_ID_LINES),
    extractTextFromPdfBinary(pdfChunks(CUSTOMER_ID_LINES)),
    extractTextFromPdfBinary(pdfWithBreaks(lined(CUSTOMER_ID_LINES))),
    preserveExtractedLineBreaks(lined(CUSTOMER_ID_LINES)),
    preserveExtractedLineBreaks(flat(CUSTOMER_ID_LINES)),
  ]) {
    assertSameState(text);
  }

  assertInterstate(FLORIDA_DELIVERY);
  assertInterstate(extractTextFromPdfBinary(pdfChunks([FLORIDA_DELIVERY])));
  assertInterstate(preserveExtractedLineBreaks(FLORIDA_DELIVERY));
  assertInterstate(STREET_APT_CITY);
  assertInterstate(preserveExtractedLineBreaks(STREET_APT_CITY));
  assertInterstate(
    extractTextFromPdfBinary(
      pdfWithBreaks(
        'Origin: 123 Main Street\nApt 4B\nHoboken, NJ 07030\nDestination: Miami, FL 33101'
      )
    )
  );
});

test('a cancellation fee does not decide whether the deposit is refundable', () => {
  for (const text of [
    CANCELLATION_FEE,
    AMBIGUOUS_FEE,
    'Deposit: $300 refundable\nCancellation fee is non-refundable',
    'Deposit: $300 refundable Cancellation fee is non-refundable within 14 days',
  ]) {
    assertDepositUnstated(text);
    assertDepositUnstated(extractTextFromPdfBinary(pdfChunks([text])));
    assertDepositUnstated(preserveExtractedLineBreaks(text));
  }

  for (const text of [
    GENUINE_DEPOSIT,
    'Deposit: $300 non-refundable\nCancellation fee is refundable',
  ]) {
    assertDepositNonRefundable(text);
    assertDepositNonRefundable(extractTextFromPdfBinary(pdfChunks([text])));
    assertDepositNonRefundable(preserveExtractedLineBreaks(text));
  }

  const windowed = analyze(`${PREAMBLE} Deposit is non-refundable within 7 days`);
  assert.equal(windowed.resolved.answers.depositNonRefundableWithinDays, '7');
  assert.equal(
    windowed.report.findings.find((item) => item.id === 'dep-nonrefundable-window')?.title,
    'Deposit is non-refundable within 7 days of the move date'
  );
});
