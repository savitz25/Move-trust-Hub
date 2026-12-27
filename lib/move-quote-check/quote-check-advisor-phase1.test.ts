import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { detectBrokerLanguage } from './broker-language';
import { compareTwoEstimates } from './compare-engine';
import { resolveAnswersForAnalysis } from './paste-parse';
import { evaluateQuoteCheck } from './rules';
import { DEFAULT_ANSWERS, type QuoteCheckAnswers } from './types';

const NO_MATCH = 'No verified FMCSA match on file';

function analyze(text: string) {
  const resolved = resolveAnswersForAnalysis(DEFAULT_ANSWERS, text);
  const report = evaluateQuoteCheck(resolved.answers, { useUserInventory: false });
  return { resolved, report };
}

test('explicit survey waiver is caught', () => {
  const { resolved, report } = analyze(
    'Binding estimate. Estimated total: $3,200. Volume: 700 cubic feet. USDOT 3999999. Shipper waives the physical in-home survey.'
  );
  assert.equal(resolved.answers.surveyWaived, 'yes');
  const finding = report.findings.find((item) => item.id === 'survey-waived');
  assert.equal(finding?.title, 'Physical in-home survey was waived');
  const increase = report.sections.find((section) => section.id === 'increase');
  assert.match(increase?.lead ?? '', /survey was waived/i);
});

test('missing itemized inventory is caught', () => {
  const { resolved, report } = analyze(
    'Binding estimate. Estimated total: $3,200. Volume: 700 cubic feet. USDOT 3999999. No itemized inventory is attached.'
  );
  assert.equal(resolved.answers.itemizedInventoryMissing, 'yes');
  const finding = report.findings.find((item) => item.id === 'inv-not-attached');
  assert.equal(finding?.title, 'No itemized inventory is attached');
  assert.match(report.sections.find((section) => section.id === 'increase')?.lead ?? '', /itemized inventory is missing/i);
});

test('non-refundable deposit window is caught', () => {
  const { resolved, report } = analyze(
    'Binding estimate. Estimated total: $4,000. Deposit: $400 by credit card. USDOT 3999999. Deposit is non-refundable within 30 days of the move date.'
  );
  assert.equal(resolved.answers.depositNonRefundableWithinDays, '30');
  const finding = report.findings.find((item) => item.id === 'dep-nonrefundable-window');
  assert.equal(finding?.title, 'Deposit is non-refundable within 30 days of the move date');
  assert.match(report.sections.find((section) => section.id === 'agreeing')?.lead ?? '', /non-refundable within 30 days/i);
});

test('indirect broker wording allows an intervening adjective', () => {
  const hit = detectBrokerLanguage('Our nationwide network of trusted moving partners will handle pickup.');
  assert.equal(hit.kind, 'wording');
  if (hit.kind === 'wording') {
    assert.match(hit.phrase, /network of trusted moving partners/i);
  }
  const { report } = analyze(
    'Binding estimate. Estimated total: $3,200. Volume: 700 cubic feet. USDOT 3999999. Our nationwide network of trusted moving partners.'
  );
  const wording = report.findings.find((item) => item.id === 'id-broker-wording');
  assert.equal(wording?.severity, 'review');
  assert.match(wording?.explanation ?? '', /trusted moving partners/i);
});

test('exact USDOT or MC lookup does not fuzzy-match a company name', () => {
  const action = readFileSync('actions/move-quote-check-match.ts', 'utf8');
  const lookup = readFileSync('lib/verify-dot/directory-lookup.ts', 'utf8');
  const role = readFileSync('lib/move-quote-check/directory-role.ts', 'utf8');
  assert.equal(action.includes('findCompanyByCarrierNumber(parsed, companyName)'), false);
  assert.equal(action.includes('findCompanyByCarrierNumber(parsed)'), true);
  assert.match(action, new RegExp(NO_MATCH.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(lookup, /quoteCheckRoleFromCompany/);
  assert.match(lookup, /resolveRegulatoryEvidenceFromCompany/);
  assert.match(role, /resolveRegulatoryEvidenceFromCompany/);
  assert.equal(action.includes('ilike'), false);
  const unmatched = evaluateQuoteCheck(DEFAULT_ANSWERS, {
    useUserInventory: false,
    directoryRecord: { matched: false },
  });
  const record = unmatched.findings.find((item) => item.id === 'id-fmcsa-record');
  assert.equal(record?.title, NO_MATCH);
  const legitimate = unmatched.sections.find((section) => section.id === 'legitimate');
  assert.match(legitimate?.lead ?? '', new RegExp(NO_MATCH));
  assert.doesNotMatch(legitimate?.lead ?? '', /\bSAFE\b|\bSCAM\b/i);
  assert.doesNotMatch(legitimate?.lead ?? '', /this company is legitimate/i);
});

test('federal 110% math is interstate non-binding only', () => {
  const base: QuoteCheckAnswers = {
    ...DEFAULT_ANSWERS,
    estimatedTotal: '4500',
    estimateCubicFeet: '900',
    estimateType: 'non_binding',
    depositAmount: '1800',
    paymentMethod: 'cash',
    companyRole: 'broker',
  };
  const interstate = compareTwoEstimates(
    { ...base, moveScope: 'interstate' },
    { ...DEFAULT_ANSWERS, estimateType: 'binding', estimatedTotal: '5200', moveScope: 'interstate' }
  );
  assert.equal(interstate.sideA.educational110, 4950);
  assert.equal(interstate.callouts.some((item) => item.id === 'a-110'), true);
  assert.match(interstate.tradeoffSummary, /\$4,950/);
  assert.match(interstate.tradeoffSummary, /49 CFR 375\.405/);

  const sameState = compareTwoEstimates(
    { ...base, moveScope: 'intrastate' },
    { ...DEFAULT_ANSWERS, estimateType: 'binding', estimatedTotal: '5200', moveScope: 'intrastate' }
  );
  assert.equal(sameState.sideA.educational110, null);
  assert.equal(sameState.callouts.some((item) => item.id === 'a-110'), false);
  assert.match(sameState.tradeoffSummary, /state tariff or rules apply/i);
  assert.doesNotMatch(sameState.tradeoffSummary, /\$4,950/);
  assert.doesNotMatch(sameState.tradeoffSummary, /49 CFR 375\.405/);

  const quote = evaluateQuoteCheck(
    { ...base, moveScope: 'intrastate' },
    { useUserInventory: false }
  );
  assert.equal(quote.exposureNote, null);
  assert.equal(quote.findings.some((item) => item.id === 'est-110-context'), false);
  assert.equal(quote.findings.some((item) => item.id === 'est-state-rules'), true);
});

test('compare tradeoff states the 4500/900 broker cash case against the 5200/1200 carrier card case', () => {
  const a: QuoteCheckAnswers = {
    ...DEFAULT_ANSWERS,
    estimatedTotal: '4500',
    estimateCubicFeet: '900',
    estimateType: 'non_binding',
    depositAmount: '1800',
    paymentMethod: 'cash',
    companyRole: 'broker',
    moveScope: 'interstate',
  };
  const b: QuoteCheckAnswers = {
    ...DEFAULT_ANSWERS,
    estimatedTotal: '5200',
    estimateCubicFeet: '1200',
    estimateType: 'binding',
    depositAmount: '520',
    paymentMethod: 'card',
    companyRole: 'carrier',
    moveScope: 'interstate',
  };
  const report = compareTwoEstimates(a, b);
  const row = (id: string) => report.matrix.find((item) => item.id === id);
  assert.equal(row('price_per_cuft')?.valueA, '$5 / cu ft');
  assert.equal(row('price_per_cuft')?.valueB, '$4.33 / cu ft');
  assert.match(row('deposit_gap')?.valueA ?? '', /40%/);
  assert.match(row('deposit_gap')?.valueA ?? '', /\$1,800/);
  assert.match(row('deposit_gap')?.valueB ?? '', /10%/);
  assert.match(row('deposit_gap')?.valueB ?? '', /\$520/);
  assert.match(row('deposit_gap')?.note ?? '', /\$1,280/);
  assert.match(row('payment_risk')?.valueA ?? '', /harder to dispute/i);
  assert.match(row('payment_risk')?.valueB ?? '', /dispute the charge/i);
  assert.match(row('payment_risk')?.note ?? '', /not a federal cap/i);
  assert.match(row('most_due')?.valueA ?? '', /\$4,950/);
  assert.match(row('most_due')?.valueB ?? '', /\$5,200 written total/);
  const text = report.tradeoffSummary;
  assert.match(text, /\$5 per cubic foot/);
  assert.match(text, /\$4,500 for 900 cu ft/);
  assert.match(text, /\$4\.33 per cubic foot/);
  assert.match(text, /\$5,200 for 1,200 cu ft/);
  assert.match(text, /larger volume of 1,200 cu ft/);
  assert.match(text, /A's rate implies \$6,000/);
  assert.match(text, /\$1,800 up front \(40%\)/);
  assert.match(text, /\$520 up front \(10%\)/);
  assert.match(text, /not a federal payment cap/i);
  assert.match(text, /broker/);
  assert.match(text, /carrier/);
  assert.match(text, /\$4,950/);
  assert.doesNotMatch(text, /\bSAFE\b|\bSCAM\b/);
});

test('landing pages render the five questions in server HTML and keep report urls out of the sitemap', () => {
  const page = readFileSync('app/(move)/tools/move-quote-check/page.tsx', 'utf8');
  const compare = readFileSync('app/(move)/tools/move-quote-check/compare/page.tsx', 'utf8');
  const copy = readFileSync('components/move-quote-check/quote-check-public-copy.tsx', 'utf8');
  const questions = readFileSync('lib/move-quote-check/consumer-questions.ts', 'utf8');
  const sitemap = readFileSync('app/sitemap.ts', 'utf8');
  assert.match(page, /QuoteCheckPublicCopy/);
  assert.match(compare, /QuoteCheckPublicCopy/);
  assert.match(copy, /CONSUMER_QUESTIONS/);
  assert.match(copy, /QUOTE_CHECK_FAQ/);
  assert.equal(copy.includes("'use client'"), false);
  assert.equal(questions.includes("'use client'"), false);
  assert.match(questions, /Is this company legitimate\?/);
  assert.match(questions, /Am I getting a reasonable price\?/);
  assert.match(questions, /What am I agreeing to\?/);
  assert.match(questions, /What could cause my price to increase\?/);
  assert.match(questions, /What should I do next\?/);
  assert.match(copy, /What Quote Check inspects/);
  assert.equal(compare.includes('Phase 4'), false);
  assert.match(compare, /Decision tool/);
  assert.match(sitemap, /\/tools\/move-quote-check'/);
  assert.match(sitemap, /\/tools\/move-quote-check\/compare'/);
  assert.equal(sitemap.includes('/tools/move-quote-check/report'), false);
  assert.match(sitemap, /indexableCoreRoutes/);
});
