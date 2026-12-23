import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseSaferHhgAuthority,
  saferEvidencePasses,
  type SaferHhgEvidence,
} from './safer-hhg-evidence';

function evidence(partial: Partial<SaferHhgEvidence>): SaferHhgEvidence {
  return {
    usdot: '100',
    category: 'hhg-carrier',
    authorityText: 'Authorized for Motor Carrier of Household Goods. USDOT status: active.',
    usdotStatus: 'active',
    mcNumbers: ['1'],
    lookupDate: '2026-12-23',
    saferAsOf: '2026-12-20',
    url: 'https://safer.fmcsa.dot.gov/',
    ...partial,
  };
}

test('household-goods carrier and broker lines pass in either order', () => {
  assert.equal(
    parseSaferHhgAuthority(
      'Authorized for Motor Carrier of Household Goods and Motor Carrier of Property (Except Household Goods).',
      'ACTIVE'
    ).category,
    'hhg-carrier'
  );
  assert.equal(
    parseSaferHhgAuthority(
      'Authorized for Motor Carrier of Property (Except Household Goods) and Motor Carrier of Household Goods.',
      'ACTIVE'
    ).category,
    'hhg-carrier'
  );
  assert.equal(
    parseSaferHhgAuthority(
      'Authorized for Broker of Household Goods and Motor Carrier of Household Goods.',
      'ACTIVE'
    ).category,
    'hhg-carrier-broker'
  );
  assert.equal(
    parseSaferHhgAuthority(
      'Authorized for Motor Carrier of Household Goods and Broker of Household Goods.',
      'ACTIVE'
    ).category,
    'hhg-carrier-broker'
  );
});

test('property-only, forwarder, inactive, and missing dates do not pass', () => {
  assert.equal(
    parseSaferHhgAuthority(
      'Authorized for Motor Carrier of Property (Except Household Goods).',
      'ACTIVE'
    ).category,
    'not-hhg'
  );
  assert.equal(
    parseSaferHhgAuthority(
      'Authorized for Freight Forwarder of Household Goods.',
      'ACTIVE'
    ).category,
    'not-hhg'
  );
  assert.equal(parseSaferHhgAuthority('Authorized for Motor Carrier of Household Goods.', 'NOT AUTHORIZED').category, 'inactive');
  assert.equal(parseSaferHhgAuthority('Authorized for Motor Carrier of Household Goods.', 'OUT OF SERVICE').category, 'inactive');
  assert.equal(parseSaferHhgAuthority('Authorized for Motor Carrier of Household Goods.', 'INACTIVE').category, 'inactive');
  assert.equal(saferEvidencePasses(null), false);
  assert.equal(saferEvidencePasses(evidence({ lookupDate: null })), false);
  assert.equal(saferEvidencePasses(evidence({ lookupDate: '' })), false);
  assert.equal(saferEvidencePasses(evidence({})), true);
});
