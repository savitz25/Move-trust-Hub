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

test.after(() => {
  globalThis.fetch = originalFetch;
});
