import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatUsd } from './format-money';
import { quoteCheckRoleFromCompany } from './directory-role';
import { resolveAnswersForAnalysis } from './paste-parse';
import { evaluateQuoteCheck } from './rules';
import { DEFAULT_ANSWERS, type QuoteCheckReport } from './types';
import type { UserInventoryTotals } from './inventory-compare';

const F1 = `SUNLINE RELOCATION GROUP - MOVING ESTIMATE. Customer: J. Doe. Pickup: Orlando, FL 32801. Delivery: Newark, NJ 07102. Move date: Feb 14, 2027. Estimate type: Non-binding estimate. Estimated volume: 650 cubic feet (approx. 4,550 lbs). Linehaul rate $3.10 per cubic foot. Estimated total: $2,015. Packing materials: extra, billed at delivery. Long carry, stairs and shuttle charges may apply. Deposit: $900 due today to reserve the date, payable by Zelle or cash. Balance due in cash or certified funds before unloading. MC# 1234567. Valuation: Released value $0.60 per pound per article included. We work with a network of licensed carriers.`;

const LEFTOVER: UserInventoryTotals = {
  cubicFeet: 68,
  weightLbs: 476,
  itemCount: 1,
  source: 'calculator_local',
  savedAt: '2026-12-21T12:00:00.000Z',
  planId: null,
  planRoute: null,
};

const CONFIRMED: UserInventoryTotals = {
  cubicFeet: 1200,
  weightLbs: 8400,
  itemCount: 40,
  source: 'calculator_local',
  savedAt: new Date().toISOString(),
  planId: 'plan-today',
  planRoute: 'Orlando, FL → Newark, NJ',
};

function titles(report: QuoteCheckReport): string[] {
  return report.findings.map((finding) => finding.title);
}

function analyze(text: string, options?: Parameters<typeof evaluateQuoteCheck>[1]) {
  const resolved = resolveAnswersForAnalysis(DEFAULT_ANSWERS, text);
  const report = evaluateQuoteCheck(resolved.answers, options);
  return { resolved, report, titles: titles(report) };
}

function roleFindings(report: QuoteCheckReport) {
  return report.findings.filter((finding) =>
    [
      'id-broker',
      'id-broker-wording',
      'id-role-unclear',
      'id-carrier',
      'id-fmcsa-broker',
      'id-fmcsa-both',
      'id-fmcsa-carrier',
    ].includes(finding.id)
  );
}

test('F11 currency formatter', () => {
  assert.equal(formatUsd(2015), '$2,015');
  assert.equal(formatUsd(2216.5), '$2,216.50');
  assert.equal(formatUsd(1320), '$1,320');
  assert.equal(formatUsd(0.6), '$0.60');
});

test('F1 full sample does not compare a leftover inventory', () => {
  const { resolved, report } = analyze(F1, { userInventory: LEFTOVER });
  assert.equal(resolved.answers.estimateWeightLbs, '4550');
  assert.equal(resolved.answers.estimateCubicFeet, '650');
  assert.equal(resolved.answers.estimatedTotal, '2015');
  assert.equal(resolved.answers.depositAmount, '900');
  const byTitle = new Map(report.findings.map((finding) => [finding.id, finding]));
  const deposit = report.findings.find((finding) => finding.id === 'dep-large-pct');
  assert.equal(deposit?.severity, 'high');
  assert.match(deposit?.title ?? '', /Deposit \$900 is 45% of the estimate/);
  const pay = report.findings.find((finding) => finding.id === 'pay-pressure');
  assert.equal(pay?.severity, 'high');
  assert.match(pay?.title ?? '', /Cash, wire, or instant-transfer/);
  const coverage = report.findings.find((finding) => finding.id === 'val-unclear');
  assert.equal(coverage?.title, 'Valuation coverage not confirmed — ask your mover.');
  assert.equal(coverage?.severity, 'review');
  assert.equal(report.findings.some((finding) => finding.id === 'val-released' || finding.id === 'val-fvp'), false);
  const missing = report.findings.find((finding) => finding.id === 'id-missing-usdot');
  assert.equal(missing?.severity, 'high');
  const cap = report.findings.find((finding) => finding.id === 'est-110-context');
  assert.equal(cap?.severity, 'info');
  assert.equal(cap?.title, 'Most you can be required to pay at delivery: $2,216.50');
  assert.match(cap?.explanation ?? '', /49 CFR 375\.405/);
  assert.match(cap?.explanation ?? '', /\$2,216\.50/);
  assert.match(cap?.explanation ?? '', /15%/);
  const wording = report.findings.find((finding) => finding.id === 'id-broker-wording');
  assert.equal(wording?.severity, 'review');
  assert.equal(wording?.title, 'Wording suggests a broker arranges this move');
  assert.match(wording?.explanation ?? '', /network of licensed carriers/);
  assert.equal(roleFindings(report).length, 1);
  assert.equal(byTitle.has('id-role-unclear'), false);
  assert.equal(report.inventoryComparison?.status, 'declined');
  assert.equal(report.inventoryComparison?.looksIncompleteOrOld, true);
  assert.match(report.inventoryComparison?.prompt ?? '', /68 cu ft, 1 items, saved/);
  assert.match(report.inventoryComparison?.body ?? '', /incomplete or old/);
  assert.equal(
    report.findings.some((finding) => finding.severity === 'high' && finding.family === 'inventory_compare'),
    false
  );
  assert.match(report.summaryBody, /not a scam verdict|not legal advice/i);
});

test('F2 network of licensed carriers is wording, not a verdict', () => {
  const { report } = analyze(
    'Binding estimate. Estimated volume: 700 cubic feet. Total: $3,200. Deposit: $300 by credit card. USDOT 3999999. We work with a network of licensed carriers.'
  );
  const roles = roleFindings(report);
  assert.equal(roles.length, 1);
  assert.equal(roles[0]?.id, 'id-broker-wording');
  assert.equal(roles[0]?.severity, 'review');
});

test('F3 partner carriers and a wide pickup window are one wording finding', () => {
  const { report } = analyze(
    'Non-binding estimate. Estimated volume: 700 cubic feet. Total: $3,200. Deposit: $300 by credit card. USDOT 3999999. Your move will be assigned to one of our partner carriers. The carrier will be confirmed 24 to 48 hours before pickup. Pickup window: 1 to 7 days.'
  );
  const roles = roleFindings(report);
  assert.equal(roles.length, 1);
  assert.equal(roles[0]?.title, 'Wording suggests a broker arranges this move');
  assert.match(roles[0]?.explanation ?? '', /partner carriers|carrier will be confirmed|1 to 7 days/i);
});

test('F4 relocation consultant and booking agent are one wording finding', () => {
  const { report } = analyze(
    'Binding estimate. Estimated volume: 700 cubic feet. Total: $3,200. Deposit: $300 by credit card. USDOT 3999999. Your relocation consultant and booking agent will coordinate your move through our nationwide network of moving partners.'
  );
  const roles = roleFindings(report);
  assert.equal(roles.length, 1);
  assert.equal(roles[0]?.id, 'id-broker-wording');
});

test('F5 an explicit broker self-description stays high and alone', () => {
  const { report } = analyze(
    'Binding estimate. Estimated volume: 700 cubic feet. Total: $3,200. USDOT 3999999 MC 1234567. NorthPoint Moving Solutions is a licensed household goods broker. Your shipment will be transported by an authorized motor carrier selected from our carrier network.'
  );
  const roles = roleFindings(report);
  assert.equal(roles.length, 1);
  assert.equal(roles[0]?.severity, 'high');
  assert.match(roles[0]?.title ?? '', /Broker indicated/);
});

test('F6 matched FMCSA broker role wins over wording', () => {
  const role = quoteCheckRoleFromCompany({
    serviceScope: 'interstate',
    entityType: 'Broker',
    services: ['Broker'],
    usdotNumber: '4094266',
    mcNumber: '1560398',
  });
  assert.equal(role, 'broker');
  const { report } = analyze(
    'Binding estimate. Estimated volume: 700 cubic feet. Total: $3,200. Deposit: $300 by credit card. USDOT 4094266. MC 1560398.',
    { directoryRole: role, useUserInventory: false }
  );
  const roles = roleFindings(report);
  assert.equal(roles.length, 1);
  assert.equal(roles[0]?.severity, 'high');
  assert.equal(roles[0]?.title, 'FMCSA lists this company as a broker');
  assert.equal(report.findings.some((finding) => finding.id === 'id-role-unclear'), false);
  assert.ok(
    report.questions.includes(
      'What is the name, USDOT and MC of the carrier that will haul my goods, and when will I know?'
    )
  );
  assert.ok(
    report.questions.includes('Has that carrier agreed in writing to honor this estimate?')
  );
});

test('F7 matched carrier plus a negation does not raise a broker finding', () => {
  const role = quoteCheckRoleFromCompany({
    serviceScope: 'interstate',
    entityType: 'Carrier',
    services: ['Carrier'],
    usdotNumber: '117631',
    mcNumber: '',
  });
  assert.equal(role, 'carrier');
  const { report } = analyze(
    'Binding estimate. Estimated volume: 700 cubic feet. Total: $3,200. Deposit: $300 by credit card. USDOT 117631. We do not use brokers. Our own crews handle every move.',
    { directoryRole: role, useUserInventory: false }
  );
  const roles = roleFindings(report);
  assert.equal(roles.length, 1);
  assert.equal(roles[0]?.severity, 'info');
  assert.equal(roles[0]?.title, 'FMCSA lists this company as a carrier');
  assert.equal(report.findings.some((finding) => /broker/i.test(finding.title) && finding.id !== 'id-fmcsa-carrier'), false);
});

test('F8 a confirmed inventory below the estimate is high priority', () => {
  const { report } = analyze(
    'Binding estimate. Estimated volume: 700 cubic feet. Total: $3,200. USDOT 3999999.',
    { userInventory: CONFIRMED, inventoryConfirmation: 'yes' }
  );
  const finding = report.findings.find((item) => item.id === 'inventory_below');
  assert.equal(finding?.severity, 'high');
  assert.equal(finding?.title, 'Estimate is 42% below your inventory');
  assert.match(finding?.explanation ?? '', /grow on moving day/i);
});

test('F9 a confirmed inventory above the estimate is review', () => {
  const { report } = analyze(
    'Binding estimate. Estimated volume: 1,600 cubic feet. Total: $3,200. USDOT 3999999.',
    { userInventory: CONFIRMED, inventoryConfirmation: 'yes' }
  );
  const finding = report.findings.find((item) => item.id === 'inventory_above');
  assert.equal(finding?.severity, 'review');
  assert.equal(finding?.title, 'Estimate is 33% above your inventory');
});

test('F10 a confirmed inventory within the threshold stays info', () => {
  const { report } = analyze(
    'Binding estimate. Estimated volume: 1,250 cubic feet. Total: $3,200. USDOT 3999999.',
    { userInventory: CONFIRMED, inventoryConfirmation: 'yes' }
  );
  const finding = report.findings.find((item) => item.id === 'inventory_aligned');
  assert.equal(finding?.severity, 'info');
  assert.equal(finding?.title, 'Volume figures are relatively close');
  assert.equal(
    report.findings.some(
      (item) => item.family === 'inventory_compare' && (item.severity === 'high' || item.severity === 'review')
    ),
    false
  );
});

test('F12 Compare Two Estimates does not show Phase 4', () => {
  const page = readFileSync('app/(move)/tools/move-quote-check/compare/page.tsx', 'utf8');
  assert.equal(page.includes('Phase 4'), false);
  assert.match(page, /Decision tool/);
});

test('a wide pickup of fewer than 3 days does not suggest a broker by itself', () => {
  const { report } = analyze(
    'Binding estimate. Estimated volume: 700 cubic feet. Total: $3,200. USDOT 3999999. Pickup window: 1 to 2 days. Our own trucks.'
  );
  assert.equal(report.findings.some((finding) => finding.id === 'id-broker-wording'), false);
});

test('both licenses ask which authority applies', () => {
  const role = quoteCheckRoleFromCompany({
    serviceScope: 'interstate',
    entityType: 'Carrier/Broker',
    services: ['Carrier / Broker'],
    usdotNumber: '2000001',
    mcNumber: '2000001',
  });
  assert.equal(role, 'both');
  const { report } = analyze(
    'Binding estimate. Estimated volume: 700 cubic feet. Total: $3,200. USDOT 2000001. We work with a network of licensed carriers.',
    { directoryRole: role, useUserInventory: false }
  );
  const roles = roleFindings(report);
  assert.equal(roles.length, 1);
  assert.equal(roles[0]?.title, 'This company holds both carrier and broker authority');
  assert.equal(roles[0]?.severity, 'review');
});
