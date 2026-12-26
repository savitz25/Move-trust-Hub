import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { resolveAnswersForAnalysis } from './paste-parse';
import { evaluateQuoteCheck } from './rules';
import { DEFAULT_ANSWERS } from './types';

const SAMPLE = `
Acme Relocation Services
Non-binding estimate.
Estimate total: $6,000
Deposit: $2,400 (40%) due now by Zelle or wire.
We arrange your move through our network of carriers.
Volume: 1,200 cubic feet
Weight: 2,000 pounds
`.trim();

test('Analyze reads pasted text without a separate scan', () => {
  const resolved = resolveAnswersForAnalysis(DEFAULT_ANSWERS, SAMPLE);
  assert.equal(resolved.consumedPaste, true);
  assert.equal(resolved.answers.depositAmount, '2400');
  assert.equal(resolved.answers.estimatedTotal, '6000');
  assert.equal(resolved.answers.companyRole, 'unclear');
  assert.match(resolved.answers.brokerWordingPhrase, /network of carriers/i);
  assert.equal(resolved.answers.paymentMethod, 'zelle');
  assert.equal(resolved.answers.usdot, '');
  assert.equal(resolved.answers.estimateCubicFeet, '1200');
  assert.equal(resolved.answers.estimateWeightLbs, '2000');

  const report = evaluateQuoteCheck(resolved.answers, { useUserInventory: false });
  const ids = new Set(report.findings.map((finding) => finding.id));
  assert.ok(ids.has('id-missing-usdot'));
  assert.ok(ids.has('id-broker-wording'));
  assert.equal(ids.has('id-broker'), false);
  assert.equal(ids.has('id-role-unclear'), false);
  assert.ok(ids.has('dep-large-pct'));
  assert.ok(ids.has('pay-pressure'));
  assert.ok(ids.has('vol-weight-inconsistent'));
  const deposit = report.findings.find((finding) => finding.id === 'dep-large-pct');
  assert.match(deposit?.title ?? '', /\$2,400/);
  assert.match(deposit?.title ?? '', /40%/);
  assert.match(report.summaryBody, /not a scam verdict/i);
  assert.doesNotMatch(report.summaryHeadline, /score|rank|best|top mover/i);
});

test('a stated USDOT is not flagged as missing', () => {
  const resolved = resolveAnswersForAnalysis(
    DEFAULT_ANSWERS,
    `${SAMPLE}\nUSDOT 3244649`
  );
  assert.equal(resolved.answers.usdot, '3244649');
  const report = evaluateQuoteCheck(resolved.answers, { useUserInventory: false });
  assert.equal(
    report.findings.some((finding) => finding.id === 'id-missing-usdot'),
    false
  );
});

test('aligned volume and weight are read without an inconsistency flag', () => {
  const resolved = resolveAnswersForAnalysis(
    DEFAULT_ANSWERS,
    'Binding estimate. Estimate total: $4,000. Volume: 1,000 cubic feet. Weight: 7,000 pounds. USDOT 3244649.'
  );
  assert.equal(resolved.answers.estimateCubicFeet, '1000');
  assert.equal(resolved.answers.estimateWeightLbs, '7000');
  const report = evaluateQuoteCheck(resolved.answers, { useUserInventory: false });
  const ids = new Set(report.findings.map((finding) => finding.id));
  assert.ok(ids.has('vol-weight-read'));
  assert.equal(ids.has('vol-weight-inconsistent'), false);
});

test('a 25% deposit is flagged with amount and percent', () => {
  const resolved = resolveAnswersForAnalysis(
    DEFAULT_ANSWERS,
    'Estimate total: $8,000. Deposit: $2,000 due at booking. USDOT 3244649. Motor carrier.'
  );
  const report = evaluateQuoteCheck(resolved.answers, { useUserInventory: false });
  const deposit = report.findings.find((finding) => finding.id === 'dep-elevated-pct');
  assert.ok(deposit);
  assert.match(deposit?.title ?? '', /\$2,000/);
  assert.match(deposit?.title ?? '', /25%/);
});

test('the Analyze button consumes pasted text in the client', () => {
  const client = readFileSync('components/move-quote-check/move-quote-check-client.tsx', 'utf8');
  assert.match(client, /resolveAnswersForAnalysis\(answers, pasteText\)/);
  assert.match(client, /Analyze this estimate/);
  const analyzeAt = client.indexOf('Analyze this estimate');
  const scanAt = client.indexOf('Scan pasted text');
  assert.ok(analyzeAt > 0 && scanAt > analyzeAt);
});
