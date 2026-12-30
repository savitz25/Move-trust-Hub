import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { test } from 'node:test';
import { compareTwoEstimates } from './compare-engine';
import {
  extractEstimateFromFile,
  extractPdfText,
  extractTextFromPdfBinary,
  extractedTextIsReadable,
} from './extract-upload';
import { saveQuoteCheckSummary } from './local-report-store';
import { readValuationChoice, resolveAnswersForAnalysis } from './paste-parse';
import { evaluateQuoteCheck } from './rules';
import { DEFAULT_ANSWERS } from './types';
import { mergeQuoteCheckIntoPlan } from '../my-move-plan/connect';

const RELEASED_UNLESS =
  'Released Value Protection applies unless Full Value Protection is selected. Estimate total: $4,200.';
const AMBIGUOUS = 'Valuation options: Full Value Protection or Released Value Protection. Estimate total: $4,200.';
const SELECTED_FVP = 'Shipper selects Full Value Protection with a $500 deductible. Estimate total: $4,200.';
const OFFER_ONLY = 'Full Value Protection is available upon request. Estimate total: $4,200. USDOT 3999999.';

function bufferOf(text: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(text);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function flatePdf(content: string): ArrayBuffer {
  const compressed = deflateSync(Buffer.from(content, 'latin1'));
  const header = Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`,
    'latin1'
  );
  const footer = Buffer.from('\nendstream\nendobj\n', 'latin1');
  const bytes = Buffer.concat([header, compressed, footer]);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

async function upload(bytes: ArrayBuffer, name: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(new Uint8Array(bytes));
  return extractEstimateFromFile(new File([copy], name, { type: 'application/pdf' }));
}

test('uncompressed and hex-encoded PDF text stay readable', async () => {
  const plain = extractTextFromPdfBinary(
    bufferOf('(Acme Relocation Services) Tj\n(Estimate total: $6,000) Tj\n')
  );
  assert.match(plain, /Acme Relocation Services/);
  assert.match(plain, /\$6,000/);
  assert.equal(extractedTextIsReadable(plain), true);

  const hex = extractTextFromPdfBinary(
    bufferOf(
      '<41636D652052656C6F636174696F6E205365727669636573> Tj\n<457374696D61746520746F74616C3A2024362C303030> Tj\n'
    )
  );
  assert.match(hex, /Acme Relocation Services/);
  assert.match(hex, /Estimate total: \$6,000/);
});

test('LibreOffice-style FlateDecode text is extracted', async () => {
  const content = [
    'BT',
    '(Acme Relocation Services) Tj',
    '(Non-binding estimate.) Tj',
    '(Estimate total: $6,000) Tj',
    '(Deposit: $1,200) Tj',
    'ET',
  ].join('\n');
  const text = await extractPdfText(flatePdf(content));
  assert.match(text, /Acme Relocation Services/);
  assert.match(text, /Estimate total: \$6,000/);
  assert.match(text, /Deposit: \$1,200/);
  const result = await upload(flatePdf(content), 'libreoffice-estimate.pdf');
  assert.equal(result.ok, true);
  assert.equal(result.quality === 'failed', false);
  assert.match(result.text, /\$6,000/);
});

test('PyMuPDF-style compressed hex text is extracted', async () => {
  const content = [
    'BT',
    '<41636D652052656C6F636174696F6E205365727669636573> Tj',
    '<4E6F6E2D62696E64696E6720657374696D6174652E> Tj',
    '<457374696D61746520746F74616C3A2024362C303030> Tj',
    'ET',
  ].join('\n');
  const text = await extractPdfText(flatePdf(content));
  assert.match(text, /Acme Relocation Services/);
  assert.match(text, /Non-binding estimate/);
  assert.match(text, /Estimate total: \$6,000/);
  const result = await upload(flatePdf(content), 'pymupdf-estimate.pdf');
  assert.equal(result.ok, true);
  assert.match(result.text, /Acme Relocation Services/);
});

test('a signature-only PDF is read as text and is not a successful estimate', async () => {
  const content = '(Customer signature) Tj\n(Date ________) Tj\n(Print name) Tj\n(Carrier signature) Tj\n';
  const uncompressed = extractTextFromPdfBinary(bufferOf(content));
  assert.match(uncompressed, /Customer signature/);
  const compressed = await extractPdfText(flatePdf(content));
  assert.match(compressed, /Customer signature/);
  const result = await upload(flatePdf(content), 'signature-only.pdf');
  assert.equal(result.ok, false);
  assert.equal(extractedTextIsReadable(result.text), true);
  assert.equal(result.quality === 'high' || result.quality === 'medium', false);
});

test('an image-only PDF does not report a successful extraction', async () => {
  const noise = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66]);
  const header = Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Type /XObject /Subtype /Image /Filter /DCTDecode /Width 2 /Height 2 /Length ${noise.length} >>\nstream\n`,
    'latin1'
  );
  const bytes = Buffer.concat([header, noise, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const text = await extractPdfText(buf);
  assert.equal(text, '');
  assert.equal(extractedTextIsReadable(text), false);
  const result = await upload(buf, 'image-only.pdf');
  assert.equal(result.ok, false);
  assert.equal(result.quality, 'failed');
  assert.match(result.message, /couldn.t read enough text/i);
});

test('conditional Full Value Protection is not confirmed coverage', () => {
  assert.equal(readValuationChoice(RELEASED_UNLESS), 'released');
  assert.equal(readValuationChoice(AMBIGUOUS), null);
  assert.equal(readValuationChoice(SELECTED_FVP), 'full_value');
  assert.equal(readValuationChoice(OFFER_ONLY), null);

  const released = resolveAnswersForAnalysis(DEFAULT_ANSWERS, RELEASED_UNLESS);
  assert.equal(released.answers.valuation, 'released');
  const releasedReport = evaluateQuoteCheck(released.answers, { useUserInventory: false });
  assert.equal(releasedReport.findings.some((finding) => finding.id === 'val-fvp'), false);
  assert.equal(releasedReport.findings.some((finding) => finding.id === 'val-released'), true);
  const releasedTitles = releasedReport.findings.map((finding) => finding.title);
  assert.equal(releasedTitles.some((title) => title === 'Full Value Protection indicated'), false);
  assert.ok(releasedTitles.some((title) => /Released value protection indicated/.test(title)));
  const saved = saveQuoteCheckSummary({
    estimateType: released.answers.estimateType,
    estimateTypeLabel: releasedReport.estimateTypeLabel,
    summaryHeadline: releasedReport.summaryHeadline,
    findingIds: releasedReport.findings.map((finding) => finding.id),
    findingTitles: releasedReport.findings.map((finding) => finding.title).slice(0, 20),
  });
  const plan = mergeQuoteCheckIntoPlan(null, saved);
  const storedTitles = plan.quoteChecks[0]?.findingTitles ?? [];
  assert.equal(storedTitles.some((title) => title === 'Full Value Protection indicated'), false);
  assert.ok(storedTitles.some((title) => title === 'Released value protection indicated'));
  const compared = compareTwoEstimates(released.answers, {
    ...DEFAULT_ANSWERS,
    companyName: 'Second Estimate',
    valuation: 'unclear',
  });
  const row = compared.matrix.find((item) => item.id === 'valuation');
  assert.equal(row?.valueA, 'Released value');
  assert.notEqual(row?.valueA, 'Full Value Protection');
  const valuationCallout = compared.callouts.find((callout) => callout.id === 'val-diff');
  assert.equal(valuationCallout?.title, 'Valuation options differ');
  assert.match(valuationCallout?.body ?? '', /A: Released value/);
  assert.doesNotMatch(valuationCallout?.body ?? '', /A: Full Value Protection/);

  const ambiguous = resolveAnswersForAnalysis(DEFAULT_ANSWERS, AMBIGUOUS);
  assert.equal(ambiguous.answers.valuation, 'unclear');
  const ambiguousReport = evaluateQuoteCheck(ambiguous.answers, { useUserInventory: false });
  assert.equal(ambiguousReport.findings.some((finding) => finding.id === 'val-unclear'), true);
  assert.equal(ambiguousReport.findings.some((finding) => finding.id === 'val-fvp'), false);
  const ambiguousCompare = compareTwoEstimates(ambiguous.answers, DEFAULT_ANSWERS);
  assert.equal(
    ambiguousCompare.matrix.find((item) => item.id === 'valuation')?.valueA,
    'Unclear'
  );

  const selected = resolveAnswersForAnalysis(DEFAULT_ANSWERS, SELECTED_FVP);
  assert.equal(selected.answers.valuation, 'full_value');
  const selectedReport = evaluateQuoteCheck(selected.answers, { useUserInventory: false });
  assert.equal(selectedReport.findings.some((finding) => finding.id === 'val-fvp'), true);
  assert.equal(
    compareTwoEstimates(selected.answers, DEFAULT_ANSWERS).matrix.find((item) => item.id === 'valuation')
      ?.valueA,
    'Full Value Protection'
  );
});
