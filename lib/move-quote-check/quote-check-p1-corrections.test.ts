import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareTwoEstimates } from './compare-engine';
import { saveCompareSummary } from './compare-save';
import {
  extractEstimateFromFile,
  extractPdfText,
  extractTextFromPdfBinary,
  extractedTextIsReadable,
} from './extract-upload';
import { parseQuoteMoney } from './format-money';
import { saveQuoteCheckSummary } from './local-report-store';
import { readValuationChoice, resolveAnswersForAnalysis } from './paste-parse';
import { buildEstimateFacts } from './report-facts';
import { evaluateQuoteCheck } from './rules';
import { DEFAULT_ANSWERS } from './types';
import { mergeQuoteCheckIntoPlan } from '../my-move-plan/connect';

const RELEASED_UNLESS =
  'Released Value Protection applies unless Full Value Protection is selected. Estimate total: $4,200.';
const AMBIGUOUS = 'Valuation options: Full Value Protection or Released Value Protection. Estimate total: $4,200.';
const SELECTED_FVP = 'Shipper selects Full Value Protection with a $500 deductible. Estimate total: $4,200.';
const OFFER_ONLY = 'Full Value Protection is available upon request. Estimate total: $4,200. USDOT 3999999.';
const MAY_SELECTED = 'Full Value Protection may be selected. Estimate total: $4,200.';
const MAY_ELECTED = 'Full Value Protection may be elected at booking. Estimate total: $4,200.';
const OPTIONAL_FVP = 'Valuation: Full Value Protection (optional). Estimate total: $4,200.';
const IF_SELECTED = 'Full Value Protection if selected.';
const COULD_SELECTED = 'Full Value Protection could be selected.';
const MIGHT_SELECTED = 'Full Value Protection might be selected.';
const HAS_NOT_SELECTED = 'Shipper has not selected Full Value Protection.';
const HAS_NOT_BEEN_SELECTED = 'Full Value Protection has not been selected.';
const SELECTS_FVP = 'Shipper selects Full Value Protection.';
const RELEASED_UNLESS_EXACT =
  'Released Value Protection applies unless Full Value Protection is selected.';

function bufferOf(text: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(text);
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

test('a PDF fragment that is not a document fails honestly', async () => {
  const fragment = bufferOf('(Customer signature) Tj\n(Date ________) Tj\n');
  const text = await extractPdfText(fragment);
  assert.equal(text, '');
  const result = await upload(fragment, 'not-a-document.pdf');
  assert.equal(result.ok, false);
  assert.equal(result.quality, 'failed');
  assert.match(result.message, /couldn.t read enough text/i);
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
  assert.equal(readValuationChoice(MAY_SELECTED), null);
  assert.equal(readValuationChoice(MAY_ELECTED), null);
  assert.equal(readValuationChoice(OPTIONAL_FVP), null);
  assert.equal(readValuationChoice(SELECTS_FVP), 'full_value');
  assert.equal(readValuationChoice(RELEASED_UNLESS_EXACT), 'released');
  for (const sentence of [
    MAY_SELECTED,
    MAY_ELECTED,
    OPTIONAL_FVP,
    IF_SELECTED,
    COULD_SELECTED,
    MIGHT_SELECTED,
    HAS_NOT_SELECTED,
    HAS_NOT_BEEN_SELECTED,
  ]) {
    const resolved = resolveAnswersForAnalysis(DEFAULT_ANSWERS, sentence);
    assert.equal(resolved.answers.valuation, 'unclear');
    const report = evaluateQuoteCheck(resolved.answers, { useUserInventory: false });
    assert.equal(report.findings.some((finding) => finding.id === 'val-fvp'), false);
    assert.equal(report.findings.some((finding) => finding.id === 'val-unclear'), true);
    const compared = compareTwoEstimates(resolved.answers, DEFAULT_ANSWERS);
    assert.equal(compared.matrix.find((item) => item.id === 'valuation')?.valueA, 'Unclear');
  }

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

test('a blank price is not zero and an explicit zero stays zero', () => {
  assert.equal(parseQuoteMoney(''), null);
  assert.equal(parseQuoteMoney('   '), null);
  assert.equal(parseQuoteMoney('$0'), 0);
  assert.equal(parseQuoteMoney('0'), 0);
  assert.equal(parseQuoteMoney('$5,200'), 5200);

  const missingFacts = buildEstimateFacts(DEFAULT_ANSWERS, {});
  assert.equal(missingFacts.find((fact) => fact.id === 'total')?.value, 'Not stated');
  assert.equal(missingFacts.find((fact) => fact.id === 'deposit')?.value, 'Not stated');
  const zeroFacts = buildEstimateFacts(
    { ...DEFAULT_ANSWERS, estimatedTotal: '$0', depositAmount: '0' },
    {}
  );
  assert.equal(zeroFacts.find((fact) => fact.id === 'total')?.value, '$0');
  assert.equal(zeroFacts.find((fact) => fact.id === 'deposit')?.value, '$0');

  const blank = { ...DEFAULT_ANSWERS, companyName: 'Blank Estimate', estimatedTotal: '', depositAmount: '' };
  const priced = {
    ...DEFAULT_ANSWERS,
    companyName: 'Priced Estimate',
    estimatedTotal: '5200',
    depositAmount: '520',
    estimateCubicFeet: '1100',
  };
  const compared = compareTwoEstimates(blank, priced);
  assert.equal(compared.price.priceA, null);
  assert.equal(compared.price.priceB, 5200);
  assert.equal(compared.price.absDiff, null);
  assert.equal(compared.price.lowerSticker, 'unknown');
  assert.equal(compared.matrix.find((row) => row.id === 'price')?.valueA, 'Not stated');
  assert.equal(compared.matrix.find((row) => row.id === 'deposit')?.valueA, 'Not stated');
  assert.equal(
    compared.callouts.some((callout) => callout.id === 'sticker-only' || callout.id === 'cheaper-less-volume'),
    false
  );
  assert.doesNotMatch(compared.tradeoffSummary, /Estimate A is/);
  assert.doesNotMatch(compared.tradeoffSummary, /up front/);
  assert.doesNotMatch(compared.tradeoffSummary, /implies/);

  const savedQuote = saveQuoteCheckSummary({
    estimateType: blank.estimateType,
    estimateTypeLabel: 'Unclear',
    summaryHeadline: 'Missing price',
    findingIds: [],
    findingTitles: [],
    estimatedTotal: blank.estimatedTotal.trim() || undefined,
    depositAmount: blank.depositAmount.trim() || undefined,
  });
  assert.equal(savedQuote.estimatedTotal, undefined);
  assert.equal(savedQuote.depositAmount, undefined);

  const savedCompare = saveCompareSummary({
    companyA: blank.companyName,
    companyB: priced.companyName,
    priceA: compared.price.priceA != null ? String(compared.price.priceA) : undefined,
    priceB: compared.price.priceB != null ? String(compared.price.priceB) : undefined,
    calloutTitles: compared.callouts.map((callout) => callout.title),
  });
  assert.equal(savedCompare.priceA, undefined);
  assert.equal(savedCompare.priceB, '5200');
  assert.equal(savedCompare.calloutTitles.some((title) => /lower on sticker|cheaper/i.test(title)), false);

  const explicitZero = compareTwoEstimates(
    { ...DEFAULT_ANSWERS, companyName: 'Zero Estimate', estimatedTotal: '0', depositAmount: '0' },
    priced
  );
  assert.equal(explicitZero.price.priceA, 0);
  assert.equal(explicitZero.matrix.find((row) => row.id === 'price')?.valueA, '$0');
  assert.equal(explicitZero.matrix.find((row) => row.id === 'deposit')?.valueA, '$0');
  assert.notEqual(explicitZero.price.lowerSticker, 'unknown');

  const none = compareTwoEstimates(
    { ...DEFAULT_ANSWERS, depositTiming: 'none', depositAmount: '' },
    DEFAULT_ANSWERS
  );
  assert.equal(none.matrix.find((row) => row.id === 'deposit')?.valueA, 'None');
});
