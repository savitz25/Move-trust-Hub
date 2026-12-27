import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

let directoryResult: { preview: Record<string, unknown> | null; slug?: string; name?: string } = {
  preview: null,
};
let suggestionResult: Record<string, unknown> | null = null;
let carrierPayload: Record<string, unknown> = {};

mock.module('next/headers', {
  namedExports: { headers: async () => new Headers() },
});
mock.module('@/lib/verify-dot/log', {
  namedExports: { logDotVerification: async () => ({ logged: false }) },
});
mock.module('@/lib/verify-dot/directory-lookup', {
  namedExports: {
    findCompanyByCarrierNumber: async () => directoryResult,
  },
});
mock.module('@/lib/suggestions/fmcsa-lookup', {
  namedExports: {
    lookupFmcsaForSuggestion: async () => suggestionResult,
  },
});
mock.module('@/lib/fmcsa/refresh/name-search', {
  namedExports: { searchFmcsaCarriersByNameAndStateForVerify: async () => [] },
});
mock.module('@/lib/logging/logger', {
  namedExports: { logger: { info() {}, warn() {}, error() {} } },
});

const originalFetch = globalThis.fetch;
globalThis.fetch = async () =>
  new Response(JSON.stringify({ content: { carrier: carrierPayload } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const actionModulePromise = import('./verify-dot');

test('full verification action preserves a live out-of-service warning through fallback enrichment', async () => {
  process.env.FMCSA_WEB_KEY = 'test-key';
  carrierPayload = {
    legalName: 'Fallback Carrier',
    allowedToOperate: 'Y',
    oosDate: '2026-01-01',
    commonAuthorityStatus: 'A',
  };
  directoryResult = { preview: null };
  suggestionResult = {
    fmcsaPreview: {
      legalName: 'Fallback Carrier',
      authorityStatus: 'Common: Active',
      source: 'fmcsa_api',
    },
  };

  const { verifyCarrierNumber } = await actionModulePromise;
  const result = await verifyCarrierNumber({ query: '76235' });

  assert.equal(result.success, true);
  assert.equal(result.preview?.outOfService, 'Yes');
});

test('full verification action decodes all-N authority as explicit Not Authorized', async () => {
  process.env.FMCSA_WEB_KEY = 'test-key';
  carrierPayload = {
    legalName: 'Local Carrier',
    allowedToOperate: 'Y',
    commonAuthorityStatus: 'N',
    contractAuthorityStatus: 'N',
    brokerAuthorityStatus: 'N',
  };
  directoryResult = { preview: null };
  suggestionResult = null;

  const { verifyCarrierNumber } = await actionModulePromise;
  const result = await verifyCarrierNumber({ query: '76235' });

  assert.equal(result.success, true);
  assert.equal(result.authorityLookup?.status, 'not_authorized');
  assert.match(result.preview?.authorityStatus ?? '', /Common: None/);
  assert.match(result.preview?.authorityStatus ?? '', /Broker: None/);
});

test('full verification action preserves a directory out-of-service warning over live FMCSA data', async () => {
  process.env.FMCSA_WEB_KEY = 'test-key';
  carrierPayload = {
    legalName: 'Directory Carrier',
    allowedToOperate: 'Y',
    commonAuthorityStatus: 'A',
  };
  directoryResult = {
    slug: 'directory-carrier',
    name: 'Directory Carrier',
    preview: {
      legalName: 'Directory Carrier',
      authorityStatus: 'Common: Active',
      outOfService: 'Yes',
      source: 'directory',
    },
  };
  suggestionResult = null;

  const { verifyCarrierNumber } = await actionModulePromise;
  const result = await verifyCarrierNumber({ query: '76235' });

  assert.equal(result.success, true);
  assert.equal(result.preview?.outOfService, 'Yes');
});

test('full verification action keeps missing authority unavailable in both snapshot fallback shapes', async () => {
  process.env.FMCSA_WEB_KEY = 'test-key';
  carrierPayload = { legalName: 'Missing Authority Carrier', allowedToOperate: 'Y' };
  directoryResult = { preview: null };

  suggestionResult = {
    fmcsaPreview: {
      legalName: 'Missing Authority Carrier',
      authorityStatus: 'Registered',
      source: 'fmcsa_api',
    },
  };
  const { verifyCarrierNumber } = await actionModulePromise;
  const first = await verifyCarrierNumber({ query: '76235' });
  assert.equal(first.authorityLookup?.status, 'missing');
  assert.equal(first.preview?.authorityStatus, undefined);
  assert.doesNotMatch(first.preview?.authorityStatus ?? '', /registered|inactive/i);

  suggestionResult = {
    legalName: 'Missing Authority Carrier',
    authorityStatus: 'Inactive',
    fmcsaPreview: null,
  };
  const second = await verifyCarrierNumber({ query: '76235' });
  assert.equal(second.authorityLookup?.status, 'missing');
  assert.equal(second.preview?.authorityStatus, undefined);
});

test('full verification action preserves explicit active fallback authority', async () => {
  process.env.FMCSA_WEB_KEY = 'test-key';
  carrierPayload = { legalName: 'Active Fallback Carrier', allowedToOperate: 'Y' };
  directoryResult = { preview: null };
  suggestionResult = {
    fmcsaPreview: {
      legalName: 'Active Fallback Carrier',
      authorityStatus: 'Common: Active',
      commonAuthorityStatus: 'A',
      source: 'fmcsa_api',
    },
  };

  const { verifyCarrierNumber } = await actionModulePromise;
  const result = await verifyCarrierNumber({ query: '76235' });

  assert.equal(result.authorityLookup?.status, 'live');
  assert.equal(result.preview?.authorityStatus, 'Common: Active');
});

test('full verification action preserves explicit no-authority fallback data', async () => {
  process.env.FMCSA_WEB_KEY = 'test-key';
  carrierPayload = { legalName: 'Local Fallback Carrier', allowedToOperate: 'Y' };
  directoryResult = { preview: null };
  suggestionResult = {
    fmcsaPreview: {
      legalName: 'Local Fallback Carrier',
      authorityStatus: 'Common: None · Contract: None · Broker: None',
      commonAuthorityStatus: 'N',
      contractAuthorityStatus: 'N',
      brokerAuthorityStatus: 'N',
      allowedToOperate: 'Y',
      usdotStatus: 'ACTIVE',
      source: 'fmcsa_api',
    },
  };

  const { verifyCarrierNumber } = await actionModulePromise;
  const result = await verifyCarrierNumber({ query: '76235' });

  assert.equal(result.authorityLookup?.status, 'not_authorized');
  assert.match(result.preview?.authorityStatus ?? '', /Common: None/);
});

test('full verification action keeps live no-authority text when directory authority conflicts', async () => {
  process.env.FMCSA_WEB_KEY = 'test-key';
  carrierPayload = {
    legalName: 'Conflicted Directory Carrier',
    allowedToOperate: 'Y',
    commonAuthorityStatus: 'N',
    contractAuthorityStatus: 'N',
    brokerAuthorityStatus: 'N',
  };
  directoryResult = {
    slug: 'conflicted-directory-carrier',
    name: 'Conflicted Directory Carrier',
    preview: {
      legalName: 'Conflicted Directory Carrier',
      authorityStatus: 'Common: Active',
      source: 'directory',
    },
  };
  suggestionResult = null;

  const { verifyCarrierNumber } = await actionModulePromise;
  const result = await verifyCarrierNumber({ query: '76235' });

  assert.equal(result.authorityLookup?.status, 'not_authorized');
  assert.match(result.preview?.authorityStatus ?? '', /Common: None/);
  assert.doesNotMatch(result.preview?.authorityStatus ?? '', /Common: Active/);
});

test.after(() => {
  globalThis.fetch = originalFetch;
});
