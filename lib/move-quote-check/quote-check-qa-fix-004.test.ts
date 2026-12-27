import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareTwoEstimates } from './compare-engine';
import {
  collapseExtractedLines,
  extractTextFromPdfBinary,
  preserveExtractedLineBreaks,
} from './extract-upload';
import { parseMoveScope, resolveAnswersForAnalysis } from './paste-parse';
import { evaluateQuoteCheck } from './rules';
import { DEFAULT_ANSWERS, type QuoteCheckAnswers } from './types';

const UNKNOWN_LINES = [
  'Origin: 123 Main Street',
  'Carrier address: Boca Raton, FL 33431',
  'Destination: Miami, FL 33101',
];
const SAME_STATE_LINES = [
  'Origin: Hoboken NJ 07030',
  'Carrier address: Boca Raton, FL 33431',
  'Destination: Newark, NJ 07102',
];
const INTERSTATE_LINES = [
  'Origin: Hoboken NJ 07030',
  'Carrier address: Dallas, TX 75201',
  'Destination: Boca Raton, FL 33431',
];
const SPREAD_LINES = ['Deposit is non-refundable', 'Delivery spread: 14 days'];
const REAL_WINDOW = 'Deposit is non-refundable within 7 days';
const PREAMBLE =
  'Non-binding estimate. Estimated total: $4,500. Volume: 900 cubic feet. USDOT 3999999.';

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

/** One PDF text operator that already contains escaped newlines. */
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

function assertUnknown(text: string) {
  assert.equal(parseMoveScope(text), 'unknown');
  const checked = analyze(`${PREAMBLE}\n${text}`);
  assert.equal(checked.resolved.answers.moveScope, 'unknown');
  assert.equal(checked.report.findings.some((item) => item.id === 'est-110-context'), false);
  assert.equal(checked.report.exposureNote, null);
}

function assertSameState(text: string) {
  assert.equal(parseMoveScope(text), 'intrastate');
  const checked = analyze(`${PREAMBLE}\n${text}`);
  assert.equal(checked.resolved.answers.moveScope, 'intrastate');
  assert.equal(checked.report.findings.some((item) => item.id === 'est-110-context'), false);
  assert.equal(checked.report.findings.some((item) => item.id === 'est-state-rules'), true);
  assert.equal(checked.report.exposureNote, null);
  const compared = compareTwoEstimates(checked.resolved.answers, {
    ...DEFAULT_ANSWERS,
    companyName: 'Estimate B',
    estimateType: 'binding',
    estimatedTotal: '5200',
    moveScope: 'interstate',
  });
  assert.equal(compared.sideA.educational110, null);
  assert.equal(compared.callouts.some((item) => item.id === 'a-110'), false);
  assert.doesNotMatch(compared.tradeoffSummary, /\$4,950/);
}

function assertInterstate110(text: string) {
  assert.equal(parseMoveScope(text), 'interstate');
  const checked = analyze(`${PREAMBLE}\n${text}`);
  assert.equal(checked.resolved.answers.moveScope, 'interstate');
  assert.equal(checked.report.findings.some((item) => item.id === 'est-110-context'), true);
  assert.match(checked.report.exposureNote?.explanation ?? '', /110%/);
  assert.match(checked.report.exposureNote?.explanation ?? '', /49 CFR 375\.405/);
  const other: QuoteCheckAnswers = {
    ...DEFAULT_ANSWERS,
    companyName: 'Estimate B',
    estimateType: 'binding',
    estimatedTotal: '5200',
    moveScope: 'interstate',
  };
  const compared = compareTwoEstimates(checked.resolved.answers, other);
  assert.equal(compared.sideA.educational110, 4950);
  assert.equal(compared.callouts.some((item) => item.id === 'a-110'), true);
  assert.match(compared.tradeoffSummary, /\$4,950/);
  assert.match(compared.tradeoffSummary, /49 CFR 375\.405/);
}

function assertNoFourteenDayDeposit(text: string) {
  const checked = analyze(`${PREAMBLE} ${text}`);
  assert.equal(checked.resolved.answers.depositNonRefundableWithinDays, '');
  assert.equal(checked.resolved.answers.depositNonRefundable, 'yes');
  assert.equal(checked.report.findings.some((item) => item.id === 'dep-nonrefundable-window'), false);
  assert.equal(
    checked.report.findings.find((item) => item.id === 'dep-nonrefundable')?.title,
    'Deposit is non-refundable'
  );
  assert.doesNotMatch(
    checked.report.sections.find((section) => section.id === 'agreeing')?.lead ?? '',
    /non-refundable within 14 days/i
  );
  assert.match(checked.resolved.answers.serviceWindowPhrase, /Delivery spread:\s*14 days/i);
}

function assertSevenDayDeposit(text: string) {
  const checked = analyze(`${PREAMBLE} ${text}`);
  assert.equal(checked.resolved.answers.depositNonRefundableWithinDays, '7');
  assert.equal(
    checked.report.findings.find((item) => item.id === 'dep-nonrefundable-window')?.title,
    'Deposit is non-refundable within 7 days of the move date'
  );
  assert.match(
    checked.report.sections.find((section) => section.id === 'agreeing')?.lead ?? '',
    /non-refundable within 7 days/i
  );
}

test('an unlabeled carrier address does not complete origin or destination', () => {
  assertUnknown(lined(UNKNOWN_LINES));
  assertUnknown(flat(UNKNOWN_LINES));
  assertUnknown(
    lined([
      'Origin: Hoboken NJ 07030',
      'Destination: 500 Ocean Drive',
      'Carrier address: Boca Raton, FL 33431',
    ])
  );
  assertUnknown(
    'Origin: Hoboken NJ 07030 Destination: 500 Ocean Drive Carrier address: Boca Raton, FL 33431'
  );

  assertSameState(lined(SAME_STATE_LINES));
  assertSameState(flat(SAME_STATE_LINES));
  assertSameState(
    lined([
      'Origin: Washington NJ 07882',
      'Carrier address: Seattle, WA 98101',
      'Destination: Newark, NJ 07102',
    ])
  );

  assert.equal(
    parseMoveScope(
      'Origin: 123 Main Street\nApt 4B\nHoboken, NJ 07030\nDestination: Miami, FL 33101'
    ),
    'interstate'
  );
  assert.equal(
    parseMoveScope(
      'Origin: Hoboken NJ 07030\nBoca Raton, FL 33431\nDestination: Newark, NJ 07102'
    ),
    'intrastate'
  );

  assertInterstate110(lined(INTERSTATE_LINES));
  assertInterstate110(flat(INTERSTATE_LINES));
});

test('a delivery spread day count is not a deposit window', () => {
  assertNoFourteenDayDeposit(lined(SPREAD_LINES));
  assertNoFourteenDayDeposit(flat(SPREAD_LINES));
  assertSevenDayDeposit(REAL_WINDOW);
  assertSevenDayDeposit(`${REAL_WINDOW}\nDelivery spread: 14 days`);
  assertSevenDayDeposit(`${REAL_WINDOW} Delivery spread: 14 days`);
});

test('PDF and image text keep carrier and spread labels off the scored fields', () => {
  const unknownPdf = extractTextFromPdfBinary(pdfChunks([PREAMBLE, ...UNKNOWN_LINES]));
  assert.doesNotMatch(unknownPdf, /\n/);
  assertUnknown(unknownPdf);

  const unknownBroken = extractTextFromPdfBinary(pdfWithBreaks(lined([PREAMBLE, ...UNKNOWN_LINES])));
  assert.match(unknownBroken, /Origin: 123 Main Street\nCarrier address:/);
  assertUnknown(unknownBroken);

  const samePdf = extractTextFromPdfBinary(pdfChunks(SAME_STATE_LINES));
  assert.doesNotMatch(samePdf, /\n/);
  assertSameState(samePdf);
  assertSameState(extractTextFromPdfBinary(pdfWithBreaks(lined(SAME_STATE_LINES))));

  const interstatePdf = extractTextFromPdfBinary(pdfChunks([PREAMBLE, ...INTERSTATE_LINES]));
  assertInterstate110(interstatePdf);
  const interstateBroken = extractTextFromPdfBinary(pdfWithBreaks(lined(INTERSTATE_LINES)));
  assert.match(interstateBroken, /\n/);
  assertInterstate110(interstateBroken);

  const spreadPdf = extractTextFromPdfBinary(pdfChunks(SPREAD_LINES));
  assert.doesNotMatch(spreadPdf, /\n/);
  assertNoFourteenDayDeposit(spreadPdf);
  const spreadBroken = extractTextFromPdfBinary(pdfWithBreaks(lined(SPREAD_LINES)));
  assert.match(spreadBroken, /non-refundable\nDelivery spread:/);
  assertNoFourteenDayDeposit(spreadBroken);

  const sevenPdf = extractTextFromPdfBinary(
    pdfChunks([REAL_WINDOW, 'Delivery spread: 14 days'])
  );
  assertSevenDayDeposit(sevenPdf);
  assertSevenDayDeposit(
    extractTextFromPdfBinary(pdfWithBreaks(`${REAL_WINDOW}\nDelivery spread: 14 days`))
  );

  const unknownImage = preserveExtractedLineBreaks(lined(UNKNOWN_LINES));
  assert.match(unknownImage, /\n/);
  assertUnknown(unknownImage);
  assert.equal(collapseExtractedLines(unknownImage), flat(UNKNOWN_LINES));
  assertUnknown(preserveExtractedLineBreaks(flat(UNKNOWN_LINES)));

  const sameImage = preserveExtractedLineBreaks(lined(SAME_STATE_LINES));
  assert.match(sameImage, /\n/);
  assertSameState(sameImage);
  assertSameState(preserveExtractedLineBreaks(flat(SAME_STATE_LINES)));

  const interstateImage = preserveExtractedLineBreaks(lined(INTERSTATE_LINES));
  assertInterstate110(interstateImage);
  assertInterstate110(preserveExtractedLineBreaks(flat(INTERSTATE_LINES)));

  const spreadImage = preserveExtractedLineBreaks(lined(SPREAD_LINES));
  assert.match(spreadImage, /non-refundable\nDelivery spread:/);
  assertNoFourteenDayDeposit(spreadImage);
  assertNoFourteenDayDeposit(preserveExtractedLineBreaks(flat(SPREAD_LINES)));

  assertSevenDayDeposit(preserveExtractedLineBreaks(REAL_WINDOW));
  assertSevenDayDeposit(
    preserveExtractedLineBreaks(`${REAL_WINDOW}\nDelivery spread: 14 days`)
  );
});
