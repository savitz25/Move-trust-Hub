import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  isPlaceholderMovingCompanyName,
  resolvedMovingCompanyName,
} from './moving-company-name';

test('placeholder detector matches DOT/MC carrier stubs only', () => {
  assert.equal(isPlaceholderMovingCompanyName('DOT 1234567 Carrier'), true);
  assert.equal(isPlaceholderMovingCompanyName('MC 987654 Carrier'), true);
  assert.equal(isPlaceholderMovingCompanyName('Acme Moving LLC'), false);
  assert.equal(isPlaceholderMovingCompanyName('DOT 1234567 Carrier Extra'), false);
});

test('existing real names stay put even when the caller sends a different companyName', () => {
  assert.equal(
    resolvedMovingCompanyName({
      currentName: 'Harbor Gate Movers',
      callerName: 'Evil Rename Inc',
      directoryName: 'Harbor Gate Moving Company',
      fmcsaLegalName: 'Harbor Gate Moving Company Inc',
      parsedDisplay: 'DOT 1002003',
    }),
    'Harbor Gate Movers'
  );
});

test('placeholder rows upgrade from directory or FMCSA, never from the caller', () => {
  assert.equal(
    resolvedMovingCompanyName({
      currentName: 'DOT 1002003 Carrier',
      callerName: 'Evil Rename Inc',
      directoryName: 'Harbor Gate Movers',
      fmcsaLegalName: 'Harbor Gate Moving Company Inc',
      parsedDisplay: 'DOT 1002003',
    }),
    'Harbor Gate Movers'
  );
  assert.equal(
    resolvedMovingCompanyName({
      currentName: 'MC 445566 Carrier',
      callerName: 'Evil Rename Inc',
      directoryName: null,
      fmcsaLegalName: 'FMCSA Legal LLC',
      parsedDisplay: 'MC 445566',
    }),
    'FMCSA Legal LLC'
  );
  assert.equal(
    resolvedMovingCompanyName({
      currentName: 'DOT 1002003 Carrier',
      callerName: 'Evil Rename Inc',
      directoryName: null,
      fmcsaLegalName: null,
      parsedDisplay: 'DOT 1002003',
    }),
    'DOT 1002003 Carrier'
  );
});

test('new rows prefer directory, then FMCSA, then caller, then the stub', () => {
  assert.equal(
    resolvedMovingCompanyName({
      currentName: null,
      callerName: 'Shopper Typed Name',
      directoryName: 'Directory Name',
      fmcsaLegalName: 'FMCSA Legal',
      parsedDisplay: 'DOT 9',
    }),
    'Directory Name'
  );
  assert.equal(
    resolvedMovingCompanyName({
      currentName: null,
      callerName: 'Shopper Typed Name',
      directoryName: null,
      fmcsaLegalName: 'FMCSA Legal',
      parsedDisplay: 'DOT 9',
    }),
    'FMCSA Legal'
  );
  assert.equal(
    resolvedMovingCompanyName({
      currentName: null,
      callerName: 'Shopper Typed Name',
      directoryName: null,
      fmcsaLegalName: null,
      parsedDisplay: 'DOT 9',
    }),
    'Shopper Typed Name'
  );
  assert.equal(
    resolvedMovingCompanyName({
      callerName: '  ',
      directoryName: 'Directory Name',
      fmcsaLegalName: 'FMCSA Legal',
      parsedDisplay: 'DOT 9',
    }),
    'Directory Name'
  );
  assert.equal(
    resolvedMovingCompanyName({
      callerName: null,
      directoryName: null,
      fmcsaLegalName: 'FMCSA Legal',
      parsedDisplay: 'DOT 9',
    }),
    'FMCSA Legal'
  );
  assert.equal(
    resolvedMovingCompanyName({
      parsedDisplay: 'DOT 9',
    }),
    'DOT 9 Carrier'
  );
});

test('findOrCreateMovingCompany never uses nameOverride as an existing-row rename', () => {
  const src = readFileSync('lib/reviews/companies.ts', 'utf8');
  const start = src.indexOf('export async function findOrCreateMovingCompany');
  const end = src.indexOf('export async function getMovingCompanyBySlug');
  const fn = src.slice(start, end);
  assert.match(fn, /resolvedMovingCompanyName/);
  assert.doesNotMatch(fn, /isPlaceholder \|\| params\.nameOverride/);
  assert.doesNotMatch(fn, /nameOverride\?\.trim\(\)\s*\|\|/);
});
