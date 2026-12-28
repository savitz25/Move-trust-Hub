import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveAnswersForAnalysis } from './paste-parse';
import { evaluateQuoteCheck } from './rules';
import { DEFAULT_ANSWERS } from './types';

const PREAMBLE =
  'Binding estimate. Estimated total: $4,000. Volume: 700 cubic feet. Deposit: $400 by credit card. USDOT 3999999.';

const CLAUSE_IDS = [
  'survey-waived',
  'inv-not-attached',
  'inv-partial',
  'dep-nonrefundable',
  'dep-nonrefundable-window',
  'id-broker-wording',
  'scope-shuttle-extra',
];

function report(text: string) {
  return evaluateQuoteCheck(resolveAnswersForAnalysis(DEFAULT_ANSWERS, text).answers);
}

function clauses(text: string): string[] {
  return report(text)
    .findings.map((finding) => finding.id)
    .filter((id) => CLAUSE_IDS.includes(id));
}

const FIRES: Record<string, string[]> = {
  'survey-waived': [
    'Shipper waives the physical in-home survey',
    'The in-home survey has been waived by the customer',
    'On-site survey: waived',
    'Waiver of physical survey signed by shipper',
    'Physical survey waiver signed by shipper',
    'By signing, customer agrees to waive their right to a physical survey of the household goods',
    'I hereby waive, in writing, the on-site\nsurvey',
    'Customer declined the in-home survey',
  ],
  'inv-not-attached': [
    'No itemized inventory is attached',
    'Itemized inventory is not attached',
    'An itemized inventory was not provided',
    'Itemized inventory has not been attached',
    'This estimate does not include an itemized inventory',
    'Itemized inventory: none',
    'No inventory list attached',
    'Itemized inventory not attached',
  ],
  'inv-partial': [
    'Inventory attached for kitchen and bedrooms only',
    'Inventory covers only the living room and garage',
    'Inventory list is limited to the main floor',
    'Partial inventory attached to this estimate',
    'The attached inventory does not include the garage or basement',
    'Garage and attic not inventoried at this time',
    'Itemized inventory: kitchen and living room only',
  ],
  'dep-nonrefundable': [
    'The deposit is non-refundable',
    'The deposit is nonrefundable',
    'The deposit is not refundable',
    'Your deposit is non refundable once paid',
    'Deposits are non-refundable',
    'A nonrefundable deposit is required to book',
    'The deposit will not be refunded for any reason',
    'No refunds on deposits after booking',
    'We do not refund deposits after booking',
  ],
  'id-broker-wording': [
    'nationwide network of trusted moving partners',
    'We use a nationwide network of trusted, licensed moving partners',
    'Backed by a network of over 500 vetted movers',
    'Your move is handled by our trusted moving partners',
    'We dispatch through our nationwide carrier network',
    'Our network of trusted moving partners and affiliated carriers; your booking agent will call',
  ],
  'scope-shuttle-extra': [
    'Shuttle service is not included',
    'shuttle billed separately if required',
    'Shuttle truck, if needed, will be charged at delivery',
    'Price does not include packing, stairs or shuttle service',
    'Not included: long carry, stairs, shuttle',
    'Additional charges may apply for stairs and shuttle',
    'Shuttle excluded from this price',
    'Shuttle: extra charge at destination',
  ],
};

for (const [id, texts] of Object.entries(FIRES)) {
  for (const text of texts) {
    test(`${id}: ${text.replace(/\n/g, ' / ')}`, () => {
      assert.deepEqual(clauses(text), [id]);
      assert.deepEqual(clauses(`${PREAMBLE} ${text}.`), [id]);
      assert.deepEqual(clauses(`${PREAMBLE}\n${text}\nCustomer signature`), [id]);
    });
  }
}

const SILENT = [
  // From the brief
  'an in-home survey was completed',
  'the deposit is fully refundable',
  'itemized inventory attached',
  'shuttle included in the price',
  'trusted by thousands of families',
  'our trusted crew will load your home',
  // Survey
  'The shipper did not waive the physical survey',
  'You may waive the physical survey in writing',
  'The physical survey has not been waived',
  'If the survey is waived, the price can change',
  'We waive the in-home survey fee',
  'Survey waiver: not signed by the customer',
  'Packing fee waived. In-home survey completed Monday',
  // Deposit
  'Deposit is refundable. Cancellation fee is not refundable',
  'Deposit: $300 refundable Storage fees are non refundable',
  // Inventory
  'Itemized inventory attached for all rooms',
  'Itemized inventory is included with this estimate',
  'Inventory list includes kitchen, bedrooms and garage',
  'Items missing from the inventory are not included in this price',
  'Inventory is for estimating purposes only',
  // Shuttle
  'Shuttle service is included at no additional charge',
  'Shuttle included, stairs are extra',
  'Price does not include packing but includes shuttle',
  'There is no extra charge for a shuttle',
  'Shuttle not required at either address',
  // Broker
  'Your trusted moving partner since 1985',
  'Trusted movers with licensed drivers',
];

for (const text of SILENT) {
  test(`silent: ${text}`, () => {
    assert.deepEqual(clauses(text), []);
    assert.deepEqual(clauses(`${PREAMBLE} ${text}.`), []);
    assert.deepEqual(clauses(`${PREAMBLE}\n${text}\nCustomer signature`), []);
  });
}

test('all six clauses on one estimate give one finding each, with a question', () => {
  const result = report(
    `${PREAMBLE} Shipper waives the physical in-home survey. Inventory attached for kitchen and bedrooms only. The deposit is non-refundable. Shuttle service is not included. We use a nationwide network of trusted moving partners and affiliated carriers.`
  );
  const found = result.findings.filter((finding) => CLAUSE_IDS.includes(finding.id));
  assert.deepEqual(
    found.map((finding) => finding.id).sort(),
    ['dep-nonrefundable', 'id-broker-wording', 'inv-partial', 'scope-shuttle-extra', 'survey-waived']
  );
  for (const finding of found) {
    assert.equal(finding.severity, 'review');
    assert.match(finding.action, /ask/i);
    assert.doesNotMatch(
      `${finding.title} ${finding.explanation} ${finding.action}`,
      /\b(?:scam|safe|legit|legitimate|score)\b/i
    );
  }
  assert.ok(result.questions.some((question) => /remaining rooms/.test(question)));
  assert.ok(result.questions.some((question) => /shuttle cost/.test(question)));
});

test('the survey finding cites the federal waiver rule and the inventory risk', () => {
  const finding = report('Shipper waives the physical in-home survey').findings.find(
    (item) => item.id === 'survey-waived'
  );
  assert.match(finding?.explanation ?? '', /your own inventory/);
  assert.match(finding?.action ?? '', /incomplete/);
  assert.match(finding?.citation ?? '', /49 CFR 375\.401\(a\)/);
});

test('deposit terms stay separate from deposit size', () => {
  const ids = report(
    'Binding estimate. Estimated total: $4,000. Deposit: $2,000. USDOT 3999999. The deposit is not refundable.'
  ).findings.map((finding) => finding.id);
  assert.ok(ids.includes('dep-large-pct'));
  assert.ok(ids.includes('dep-nonrefundable'));
});

test('a missing inventory wins over the generic inventory finding', () => {
  const ids = report('No itemized inventory is attached').findings.map((finding) => finding.id);
  assert.ok(ids.includes('inv-not-attached'));
  assert.equal(ids.includes('inv-unsure'), false);
});
