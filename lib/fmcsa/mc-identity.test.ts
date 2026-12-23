import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  mcDigitsForDisplay,
  officialMcDigits,
  searchedMcAcceptsCompany,
  usdotsForOfficialMc,
} from '@/lib/fmcsa/mc-identity';

test('reviewed SAFER MC replaces the stored number for American Van Lines and Gentle Giant', () => {
  assert.deepEqual(officialMcDigits('614506'), ['294798']);
  assert.deepEqual(officialMcDigits('0373544'), ['218762']);
  assert.deepEqual(usdotsForOfficialMc('MC-294798'), ['614506']);
  assert.deepEqual(usdotsForOfficialMc('218762'), ['373544']);
  assert.equal(usdotsForOfficialMc('295026').length, 0);
  assert.equal(usdotsForOfficialMc('228137').length, 0);
  assert.equal(searchedMcAcceptsCompany('614506', '295026', '294798'), true);
  assert.equal(searchedMcAcceptsCompany('614506', 'MC-295026', '295026'), false);
  assert.equal(searchedMcAcceptsCompany('373544', '228137', '218762'), true);
  assert.equal(searchedMcAcceptsCompany('373544', '228137', '228137'), false);
  assert.equal(searchedMcAcceptsCompany('3244649', '1019808', '1019808'), true);
  assert.equal(mcDigitsForDisplay('614506', '295026'), '294798');
  assert.equal(mcDigitsForDisplay('3244649', '1019808'), '1019808');
});
