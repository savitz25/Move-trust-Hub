import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { extractTextFromPdfBinary } from './extract-upload';
import { resolveAnswersForAnalysis } from './paste-parse';
import {
  applyDocumentTone,
  assessEstimateDocument,
  buildEstimateFacts,
  quoteReportTone,
} from './report-facts';
import { evaluateQuoteCheck } from './rules';
import { DEFAULT_ANSWERS } from './types';

const READABLE = `
Acme Relocation Services
Non-binding estimate.
Estimate total: $6,000
Deposit: $2,400 (40%) due now by Zelle or wire.
We arrange your move through our network of carriers.
Volume: 1,200 cubic feet
Weight: 2,000 pounds
`.trim();

const INCOMPLETE = `
Northwind Moving
Binding estimate for a local move.
Call the office for the price.
`.trim();

function pdfWithLiteral(literal: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(`%PDF-1.1\n(${literal}) Tj\n`);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function fact(answers: ReturnType<typeof resolveAnswersForAnalysis>, id: string) {
  const rows = buildEstimateFacts(answers.answers, answers.sources);
  const row = rows.find((item) => item.id === id);
  assert.ok(row, id);
  return row;
}

test('a readable pasted estimate opens with the extracted facts', () => {
  const resolved = resolveAnswersForAnalysis(DEFAULT_ANSWERS, READABLE);
  assert.equal(assessEstimateDocument(READABLE).read, 'readable');
  assert.equal(quoteReportTone('readable', resolved.answers), 'normal');

  const company = fact(resolved, 'company');
  assert.equal(company.value, 'Acme Relocation Services');
  assert.equal(company.status, 'extracted');

  const total = fact(resolved, 'total');
  assert.equal(total.value, '$6,000');
  assert.equal(total.status, 'extracted');

  const deposit = fact(resolved, 'deposit');
  assert.match(deposit.value, /\$2,400/);
  assert.match(deposit.value, /40%/);
  assert.equal(deposit.status, 'extracted');

  const cubic = fact(resolved, 'cubicFeet');
  assert.match(cubic.value, /1,200 cu\. ft\./);
  assert.equal(cubic.status, 'extracted');

  const weight = fact(resolved, 'weight');
  assert.match(weight.value, /2,000 lb/);
  assert.equal(weight.status, 'extracted');

  const estimateType = fact(resolved, 'estimateType');
  assert.equal(estimateType.value, 'Non-binding');
  assert.equal(estimateType.status, 'extracted');

  const payment = fact(resolved, 'payment');
  assert.match(payment.value, /Zelle/);
  assert.equal(payment.status, 'extracted');

  const inventory = fact(resolved, 'inventory');
  assert.equal(inventory.value, 'Not read');
  assert.equal(inventory.status, 'missing');

  const report = evaluateQuoteCheck(resolved.answers, {
    useUserInventory: false,
    documentRead: 'readable',
  });
  assert.match(report.summaryHeadline, /before paying a deposit/i);
  assert.doesNotMatch(report.summaryHeadline, /relatively complete/i);
  assert.doesNotMatch(report.summaryHeadline, /did not produce a readable estimate/i);
  assert.ok(report.findings.some((finding) => finding.id === 'id-missing-usdot'));
  assert.ok(report.findings.some((finding) => finding.id === 'dep-large-pct'));
  assert.ok(
    report.questions.some((question) => /payment methods|deposit/i.test(question))
  );
});

test('an incomplete estimate marks unread terms and does not look complete', () => {
  const resolved = resolveAnswersForAnalysis(DEFAULT_ANSWERS, INCOMPLETE);
  assert.equal(assessEstimateDocument(INCOMPLETE).read, 'incomplete');
  assert.equal(quoteReportTone('incomplete', resolved.answers), 'partial');
  assert.equal(fact(resolved, 'company').status, 'extracted');
  assert.equal(fact(resolved, 'estimateType').value, 'Binding');
  assert.equal(fact(resolved, 'total').value, 'Not stated');
  assert.equal(fact(resolved, 'deposit').value, 'Not stated');
  assert.equal(fact(resolved, 'total').status, 'missing');
  assert.equal(fact(resolved, 'deposit').status, 'missing');
  assert.equal(fact(resolved, 'cubicFeet').status, 'missing');
  assert.equal(fact(resolved, 'weight').status, 'missing');
  assert.equal(fact(resolved, 'payment').status, 'missing');

  const report = evaluateQuoteCheck(resolved.answers, {
    useUserInventory: false,
    documentRead: 'incomplete',
  });
  assert.doesNotMatch(report.summaryHeadline, /relatively complete/i);
  assert.match(report.summaryBody, /not a scam verdict|not read|before you pay a deposit/i);
  assert.ok(report.questions.length > 0);
});

test('a signature-only PDF is not a complete quote', () => {
  const text = extractTextFromPdfBinary(
    pdfWithLiteral(
      'Customer signature Date ________ Print name Carrier signature Signed'
    )
  );
  assert.match(text, /Customer signature/i);
  assert.equal(assessEstimateDocument(text).read, 'unreadable');
  const resolved = resolveAnswersForAnalysis(DEFAULT_ANSWERS, text);
  for (const id of ['company', 'cubicFeet', 'weight', 'payment'] as const) {
    assert.equal(fact(resolved, id).status, 'missing');
    assert.equal(fact(resolved, id).value, 'Not read');
  }
  for (const id of ['total', 'deposit'] as const) {
    assert.equal(fact(resolved, id).status, 'missing');
    assert.equal(fact(resolved, id).value, 'Not stated');
  }
  const report = evaluateQuoteCheck(resolved.answers, {
    useUserInventory: false,
    documentRead: 'unreadable',
  });
  assert.equal(report.summaryHeadline, 'This document did not produce a readable estimate');
  assert.match(report.summaryBody, /not a complete quote/i);
  assert.match(report.summaryBody, /not a reason to pay a deposit/i);
  assert.ok(report.findings.some((finding) => finding.id === 'id-missing-usdot'));
  assert.ok(report.questions.some((question) => /USDOT/i.test(question)));
});

test('typed answers stay distinct from extracted answers', () => {
  const entered = buildEstimateFacts(
    {
      ...DEFAULT_ANSWERS,
      companyName: 'Typed Movers',
      estimatedTotal: '4000',
      estimateType: 'binding',
    },
    {}
  );
  assert.equal(entered.find((item) => item.id === 'company')?.status, 'entered');
  assert.equal(entered.find((item) => item.id === 'total')?.status, 'entered');
  assert.equal(entered.find((item) => item.id === 'deposit')?.status, 'missing');
  assert.equal(
    quoteReportTone('unreadable', {
      ...DEFAULT_ANSWERS,
      companyName: 'Typed Movers',
      estimatedTotal: '4000',
      depositAmount: '500',
    }),
    'normal'
  );
  const kept = applyDocumentTone(
    'Looks relatively complete based on your answers',
    'Completeness is not an endorsement.',
    'manual',
    DEFAULT_ANSWERS
  );
  assert.equal(kept.summaryHeadline, 'Looks relatively complete based on your answers');
  const partial = applyDocumentTone(
    'Looks relatively complete based on your answers',
    'Completeness is not an endorsement.',
    'incomplete',
    { ...DEFAULT_ANSWERS, companyName: 'Northwind Moving' }
  );
  assert.equal(partial.summaryHeadline, 'Only part of this estimate could be read');
  assert.match(partial.summaryBody, /not read/i);
});

test('the report screen leads with facts, save, and compare, and does not import line items', () => {
  const client = readFileSync(
    'components/move-quote-check/move-quote-check-client.tsx',
    'utf8'
  );
  const upload = readFileSync(
    'components/move-quote-check/estimate-upload-assist.tsx',
    'utf8'
  );
  const facts = readFileSync('lib/move-quote-check/report-facts.ts', 'utf8');
  assert.match(client, /What was read from this estimate/);
  assert.match(client, /Save to My Move/);
  assert.match(client, /Compare a second estimate/);
  assert.match(client, /Ask before you pay a deposit/);
  assert.match(client, /Estimate line items are not copied into Inventory/);
  assert.match(client, /Update your saved inventory/);
  assert.doesNotMatch(client, /Review \/ update inventory/);
  assert.doesNotMatch(client, /trackQuoteCheckInventoryReviewClick/);
  assert.match(client, /uploadReadRef/);
  assert.match(upload, /suggestions: \[\]/);
  assert.match(facts, /Not read/);
  assert.doesNotMatch(facts, /localStorage/);
});
