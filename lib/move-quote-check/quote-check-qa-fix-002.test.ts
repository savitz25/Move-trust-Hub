import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compareTwoEstimates } from './compare-engine';
import { parseMoveScope, resolveAnswersForAnalysis } from './paste-parse';
import { evaluateQuoteCheck } from './rules';
import { DEFAULT_ANSWERS, type QuoteCheckAnswers } from './types';

const NO_MATCH = 'No verified FMCSA match on file';
const HOBOKEN_TO_BOCA = 'Origin: Hoboken NJ 07030\nDestination: Boca Raton, FL 33431';
const BOCA_TO_HOBOKEN = 'Pickup: Boca Raton Florida\nDelivery: Hoboken, NJ 07030';
const SAME_STATE = 'Origin: Hoboken NJ 07030\nDestination: Newark, NJ 07102';

function analyze(text: string, options?: Parameters<typeof evaluateQuoteCheck>[1]) {
  const resolved = resolveAnswersForAnalysis(DEFAULT_ANSWERS, text);
  const report = evaluateQuoteCheck(resolved.answers, { useUserInventory: false, ...options });
  return { resolved, report };
}

function nonBindingPaste(route: string): string {
  return `Non-binding estimate. Estimated total: $4,500. Volume: 900 cubic feet. USDOT 3999999.\n${route}`;
}

function functionBody(source: string, name: string): string {
  const start = source.indexOf(`async function ${name}`);
  assert.ok(start >= 0, `missing ${name}`);
  const next = source.indexOf('\n  async function ', start + name.length);
  return source.slice(start, next === -1 ? source.length : next);
}

test('labeled city and state lines stay on their own line and detect City ST ZIP', () => {
  assert.equal(parseMoveScope(HOBOKEN_TO_BOCA), 'interstate');
  assert.equal(parseMoveScope(BOCA_TO_HOBOKEN), 'interstate');
  assert.equal(parseMoveScope(SAME_STATE), 'intrastate');
  assert.equal(
    parseMoveScope('Pickup: Miami, FL 33101\nDelivery: Tampa Florida'),
    'intrastate'
  );
  assert.equal(
    parseMoveScope('Origin: Washington NJ 07882\nDestination: Miami, FL 33101'),
    'interstate'
  );

  const hoboken = analyze(nonBindingPaste(HOBOKEN_TO_BOCA));
  assert.equal(hoboken.resolved.answers.moveScope, 'interstate');
  assert.equal(hoboken.report.findings.some((item) => item.id === 'est-110-context'), true);
  assert.match(hoboken.report.exposureNote?.explanation ?? '', /110%/);
  assert.match(hoboken.report.exposureNote?.explanation ?? '', /49 CFR 375\.405/);

  const florida = analyze(nonBindingPaste(BOCA_TO_HOBOKEN));
  assert.equal(florida.resolved.answers.moveScope, 'interstate');
  const compared = compareTwoEstimates(florida.resolved.answers, {
    ...DEFAULT_ANSWERS,
    estimateType: 'binding',
    estimatedTotal: '5200',
    moveScope: 'interstate',
  });
  assert.equal(compared.sideA.educational110, 4950);
  assert.equal(compared.callouts.some((item) => item.id === 'a-110'), true);
  assert.match(compared.tradeoffSummary, /\$4,950/);
  assert.match(compared.tradeoffSummary, /49 CFR 375\.405/);

  const same = analyze(nonBindingPaste(SAME_STATE));
  assert.equal(same.resolved.answers.moveScope, 'intrastate');
  assert.equal(same.report.findings.some((item) => item.id === 'est-110-context'), false);
  assert.equal(same.report.findings.some((item) => item.id === 'est-state-rules'), true);
  const sameCompare = compareTwoEstimates(same.resolved.answers, {
    ...same.resolved.answers,
    companyName: 'Estimate B',
  });
  assert.equal(
    sameCompare.callouts.some((item) => item.id === 'a-110' || item.id === 'b-110'),
    false
  );
  assert.match(sameCompare.tradeoffSummary, /federal 110% rule is not applied/i);
});

test('FMCSA directory role wins over estimate wording in Compare', () => {
  const a: QuoteCheckAnswers = {
    ...DEFAULT_ANSWERS,
    companyName: 'Estimate A',
    companyRole: 'carrier',
    estimatedTotal: '4500',
    estimateType: 'non_binding',
    moveScope: 'interstate',
  };
  const b: QuoteCheckAnswers = {
    ...DEFAULT_ANSWERS,
    companyName: 'Estimate B',
    companyRole: 'broker',
    estimatedTotal: '5200',
    estimateType: 'binding',
    moveScope: 'interstate',
  };
  const report = compareTwoEstimates(a, b, {
    directoryRoleA: 'broker',
    directoryRoleB: 'carrier',
  });
  const role = report.matrix.find((item) => item.id === 'role');
  assert.equal(role?.valueA, 'Broker');
  assert.equal(role?.valueB, 'Carrier / mover');
  assert.match(report.tradeoffSummary, /A is described as a broker\./);
  assert.match(report.tradeoffSummary, /B is described as a carrier \/ mover\./);
  assert.equal(report.callouts.some((item) => item.id === 'a-fmcsa-broker'), true);
  assert.equal(report.callouts.some((item) => item.id === 'b-fmcsa-broker'), false);
  assert.equal(report.callouts.some((item) => item.id === 'b-fmcsa-carrier'), true);
});

test('a non-refundable deposit does not take a day count from the next line', () => {
  const crossed = analyze(
    'Binding estimate. Estimated total: $4,000. Deposit: $400 by credit card. USDOT 3999999. Deposit is non-refundable\nDelivery window: 14 days'
  );
  assert.equal(crossed.resolved.answers.depositNonRefundableWithinDays, '');
  assert.equal(crossed.resolved.answers.depositNonRefundable, 'yes');
  assert.match(crossed.resolved.answers.serviceWindowPhrase, /14 days/i);
  const bareFinding = crossed.report.findings.find((item) => item.id === 'dep-nonrefundable');
  assert.equal(bareFinding?.title, 'Deposit is non-refundable');
  assert.equal(crossed.report.findings.some((item) => item.id === 'dep-nonrefundable-window'), false);
  assert.doesNotMatch(bareFinding?.explanation ?? '', /14/);
  assert.match(
    crossed.report.sections.find((section) => section.id === 'agreeing')?.lead ?? '',
    /deposit is non-refundable/i
  );
  assert.doesNotMatch(
    crossed.report.sections.find((section) => section.id === 'agreeing')?.lead ?? '',
    /non-refundable within 14 days/i
  );

  const reversed = analyze(
    'Binding estimate. Estimated total: $4,000. Deposit: $400 by credit card. USDOT 3999999. Within 30 days of the move date, the deposit is non-refundable.'
  );
  assert.equal(reversed.resolved.answers.depositNonRefundableWithinDays, '30');
  assert.equal(
    reversed.report.findings.find((item) => item.id === 'dep-nonrefundable-window')?.title,
    'Deposit is non-refundable within 30 days of the move date'
  );

  const bare = analyze(
    'Binding estimate. Estimated total: $4,000. Deposit: $400 by credit card. USDOT 3999999. Deposit is non-refundable.'
  );
  assert.equal(bare.resolved.answers.depositNonRefundableWithinDays, '');
  assert.equal(bare.resolved.answers.depositNonRefundable, 'yes');
  assert.equal(
    bare.report.findings.find((item) => item.id === 'dep-nonrefundable')?.title,
    'Deposit is non-refundable'
  );
});

test('an unstated company role is not called a unclear', () => {
  const report = compareTwoEstimates(DEFAULT_ANSWERS, {
    ...DEFAULT_ANSWERS,
    companyRole: 'broker',
  });
  assert.match(report.tradeoffSummary, /A's role is not stated\./);
  assert.match(report.tradeoffSummary, /B is described as a broker\./);
  assert.doesNotMatch(report.tradeoffSummary, /a unclear/);
});

test('restoring a saved report re-scores the exact USDOT or MC match', () => {
  const saved: QuoteCheckAnswers = {
    ...DEFAULT_ANSWERS,
    usdot: '4094266',
    mcNumber: '1560398',
    companyRole: 'unclear',
    companyName: 'Saved Mover',
    estimateType: 'binding',
    estimatedTotal: '3200',
  };
  const matched = evaluateQuoteCheck(saved, {
    useUserInventory: false,
    directoryRole: 'broker',
    directoryRecord: { matched: true, name: 'Saved Mover' },
  });
  assert.equal(matched.findings.some((item) => item.id === 'id-missing-usdot'), false);
  assert.equal(matched.findings.some((item) => item.id === 'id-role-unclear'), false);
  assert.equal(
    matched.findings.find((item) => item.id === 'id-fmcsa-broker')?.title,
    'FMCSA lists this company as a broker'
  );

  const missed = evaluateQuoteCheck(saved, {
    useUserInventory: false,
    directoryRole: null,
    directoryRecord: { matched: false },
  });
  assert.equal(missed.findings.some((item) => item.id === 'id-missing-usdot'), false);
  assert.equal(
    missed.findings.find((item) => item.id === 'id-fmcsa-record')?.title,
    NO_MATCH
  );
  assert.match(
    missed.sections.find((section) => section.id === 'legitimate')?.lead ?? '',
    new RegExp(NO_MATCH)
  );

  const quoteClient = readFileSync(
    'components/move-quote-check/move-quote-check-client.tsx',
    'utf8'
  );
  const compareClient = readFileSync(
    'components/move-quote-check/compare-two-estimates-client.tsx',
    'utf8'
  );
  assert.match(quoteClient, /draft\.step === 'report'/);
  assert.match(quoteClient, /restoreSavedQuoteCheckReport\(restored, inv, confirmation\)/);
  const quoteRestore = functionBody(quoteClient, 'restoreSavedQuoteCheckReport');
  assert.match(quoteRestore, /usdot: working\.usdot/);
  assert.match(quoteRestore, /mcNumber: working\.mcNumber/);
  assert.equal(quoteRestore.includes('companyName'), false);
  assert.match(quoteRestore, /setDirectoryMatch\(match\)/);
  assert.match(quoteRestore, /match\.directoryRole/);
  assert.match(quoteRestore, /scoreReport\(/);
  assert.match(quoteClient, /Checking the saved USDOT or MC/);

  assert.match(compareClient, /nextPhase === 'report'/);
  assert.match(compareClient, /restoreSavedCompareMatch\(nextA, nextB, inv, confirmation\)/);
  const compareRestore = functionBody(compareClient, 'restoreSavedCompareMatch');
  assert.match(compareRestore, /usdot: a\.usdot/);
  assert.match(compareRestore, /mcNumber: a\.mcNumber/);
  assert.match(compareRestore, /usdot: b\.usdot/);
  assert.match(compareRestore, /mcNumber: b\.mcNumber/);
  assert.equal(compareRestore.includes('companyName'), false);
  assert.match(compareRestore, /setMatchA\(resolvedA\)/);
  assert.match(compareRestore, /setMatchB\(resolvedB\)/);
  assert.match(compareRestore, /directoryRoleA: resolvedA\.directoryRole/);
  assert.match(compareRestore, /directoryRoleB: resolvedB\.directoryRole/);
  assert.match(compareRestore, /compareTwoEstimates\(/);
  assert.match(compareClient, /match\.profileHref|directoryMatch\.profileHref/);
});

test('public copy stays below the tools and report urls stay out of the sitemap', () => {
  const page = readFileSync('app/(move)/tools/move-quote-check/page.tsx', 'utf8');
  const compare = readFileSync('app/(move)/tools/move-quote-check/compare/page.tsx', 'utf8');
  const copy = readFileSync('components/move-quote-check/quote-check-public-copy.tsx', 'utf8');
  const sitemap = readFileSync('app/sitemap.ts', 'utf8');
  assert.ok(page.indexOf('<MoveQuoteCheckClient') < page.indexOf('<QuoteCheckPublicCopy'));
  assert.ok(compare.indexOf('<CompareTwoEstimatesClient') < compare.indexOf('<QuoteCheckPublicCopy'));
  assert.equal(copy.includes("'use client'"), false);
  assert.match(copy, /CONSUMER_QUESTIONS/);
  assert.equal(sitemap.includes('/tools/move-quote-check/report'), false);
  assert.match(sitemap, /route === '\/tools\/move-quote-check' \|\| route === '\/tools\/move-quote-check\/compare'/);
});
