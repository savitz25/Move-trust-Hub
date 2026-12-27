import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareTwoEstimates } from './compare-engine';
import { collapseExtractedLines, extractTextFromPdfBinary } from './extract-upload';
import { parseMoveScope, resolveAnswersForAnalysis } from './paste-parse';
import { evaluateQuoteCheck } from './rules';
import { DEFAULT_ANSWERS, type QuoteCheckAnswers } from './types';

const JOINED_HOBOKEN =
  'Origin: Hoboken NJ 07030 Destination: Boca Raton, FL 33431';
const JOINED_BOCA = 'Pickup: Boca Raton Florida Delivery: Hoboken, NJ 07030';
const MULTILINE_STREET =
  'Origin: 123 Main Street\nHoboken, NJ 07030\nDestination: Boca Raton, FL 33431';
const NO_BORROW =
  'Origin: 123 Main Street\nPlease call the office\nDestination: Boca Raton, FL 33431';

function pdfLines(lines: string[]): ArrayBuffer {
  const body = lines.map((line) => `(${line}) Tj\n`).join('');
  const bytes = new TextEncoder().encode(body);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function analyze(text: string) {
  const resolved = resolveAnswersForAnalysis(DEFAULT_ANSWERS, text);
  const report = evaluateQuoteCheck(resolved.answers, { useUserInventory: false });
  return { resolved, report };
}

function nonBinding(route: string): string {
  return `Non-binding estimate. Estimated total: $4,500. Volume: 900 cubic feet. USDOT 3999999. ${route}`;
}

function assertInterstate110(text: string) {
  const checked = analyze(text);
  assert.equal(checked.resolved.answers.moveScope, 'interstate');
  assert.equal(checked.resolved.answers.depositNonRefundableWithinDays, '');
  assert.equal(checked.resolved.answers.depositNonRefundable, 'yes');
  assert.match(checked.resolved.answers.serviceWindowPhrase, /14 days/i);
  assert.doesNotMatch(checked.resolved.answers.serviceWindowPhrase, /Boca|Hoboken/i);
  assert.equal(checked.report.findings.some((item) => item.id === 'est-110-context'), true);
  assert.equal(checked.report.findings.some((item) => item.id === 'dep-nonrefundable-window'), false);
  assert.equal(
    checked.report.findings.find((item) => item.id === 'dep-nonrefundable')?.title,
    'Deposit is non-refundable'
  );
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

test('joined upload lines stop at the next label and keep the 110% rule', () => {
  const deposit = 'Deposit is non-refundable Delivery window: 14 days';
  assert.equal(parseMoveScope(`${JOINED_HOBOKEN} ${deposit}`), 'interstate');
  assert.equal(parseMoveScope(`${JOINED_BOCA} ${deposit}`), 'interstate');
  assert.equal(
    parseMoveScope(
      'Origin: Hoboken NJ 07030 Delivery window: 14 days Destination: Boca Raton, FL 33431'
    ),
    'interstate'
  );
  assert.equal(
    parseMoveScope('Origin: Hoboken NJ 07030 Destination: Newark, NJ 07102'),
    'intrastate'
  );
  assert.equal(parseMoveScope(NO_BORROW), 'unknown');

  assertInterstate110(nonBinding(`${JOINED_HOBOKEN} ${deposit}`));
  assertInterstate110(nonBinding(`${JOINED_BOCA} ${deposit}`));
});

test('a street line continues onto the next address line and does not borrow a state', () => {
  assert.equal(parseMoveScope(MULTILINE_STREET), 'interstate');
  assert.equal(
    parseMoveScope('Origin: 123 Main Street\nHoboken, NJ 07030\nDestination: Newark, NJ 07102'),
    'intrastate'
  );
  assert.equal(parseMoveScope(NO_BORROW), 'unknown');
  assert.equal(
    parseMoveScope('Pickup: 10 River Road\nApt 4\nBoca Raton Florida\nDelivery: Hoboken, NJ 07030'),
    'interstate'
  );

  const checked = analyze(nonBinding(MULTILINE_STREET));
  assert.equal(checked.resolved.answers.moveScope, 'interstate');
  assert.equal(checked.report.findings.some((item) => item.id === 'est-110-context'), true);
  const compared = compareTwoEstimates(checked.resolved.answers, {
    ...DEFAULT_ANSWERS,
    companyName: 'Estimate B',
    estimateType: 'binding',
    estimatedTotal: '5200',
    moveScope: 'intrastate',
  });
  assert.equal(compared.sideA.educational110, 4950);
  assert.equal(compared.callouts.some((item) => item.id === 'a-110'), true);
  assert.equal(compared.callouts.some((item) => item.id === 'b-110'), false);
});

test('PDF text harvest and image OCR flattening keep interstate scope and the deposit line', () => {
  const lines = [
    'Non-binding estimate. Estimated total: $4,500. Volume: 900 cubic feet. USDOT 3999999.',
    'Origin: Hoboken NJ 07030',
    'Destination: Boca Raton, FL 33431',
    'Deposit is non-refundable',
    'Delivery window: 14 days',
  ];
  const fromPdf = extractTextFromPdfBinary(pdfLines(lines));
  assert.match(fromPdf, /Origin: Hoboken NJ 07030 Destination: Boca Raton, FL 33431/);
  assert.doesNotMatch(fromPdf, /\n/);
  assertInterstate110(fromPdf);

  const fromImage = collapseExtractedLines(lines.join('\n'));
  assert.equal(fromImage, fromPdf);
  assertInterstate110(fromImage);

  const bocaLines = [
    'Non-binding estimate. Estimated total: $4,500. Volume: 900 cubic feet. USDOT 3999999.',
    'Pickup: Boca Raton Florida',
    'Delivery: Hoboken, NJ 07030',
    'Deposit is non-refundable',
    'Delivery window: 14 days',
  ];
  assertInterstate110(extractTextFromPdfBinary(pdfLines(bocaLines)));
  assertInterstate110(collapseExtractedLines(bocaLines.join('\n')));
});

test('restoring a saved compare still re-scores each saved USDOT', () => {
  const savedA: QuoteCheckAnswers = {
    ...DEFAULT_ANSWERS,
    companyName: 'Estimate A',
    usdot: '4094266',
    mcNumber: '1560398',
    companyRole: 'unclear',
    estimateType: 'non_binding',
    estimatedTotal: '4500',
    moveScope: 'interstate',
  };
  const savedB: QuoteCheckAnswers = {
    ...DEFAULT_ANSWERS,
    companyName: 'Estimate B',
    usdot: '1200000',
    mcNumber: '200000',
    companyRole: 'carrier',
    estimateType: 'binding',
    estimatedTotal: '5200',
    moveScope: 'interstate',
  };
  const compared = compareTwoEstimates(savedA, savedB, {
    directoryRoleA: 'broker',
    directoryRoleB: 'carrier',
  });
  assert.match(compared.tradeoffSummary, /A is described as a broker\./);
  assert.match(compared.tradeoffSummary, /B is described as a carrier \/ mover\./);
  assert.equal(compared.callouts.some((item) => item.id === 'a-fmcsa-broker'), true);
  assert.equal(compared.sideA.educational110, 4950);
});
