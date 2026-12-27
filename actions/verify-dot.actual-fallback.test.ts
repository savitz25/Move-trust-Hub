import assert from 'node:assert/strict';
import React from 'react';
import { mock, test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { FmcsaCarrierSnapshot } from '@/lib/fmcsa/refresh/types';

let directoryResult: { preview: Record<string, unknown> | null; slug?: string; name?: string } = {
  preview: null,
};
let snapshot: FmcsaCarrierSnapshot | null = null;
let carrierPayload: Record<string, unknown> = {};

mock.module('next/headers', {
  namedExports: { headers: async () => new Headers() },
});
mock.module('@/lib/verify-dot/log', {
  namedExports: { logDotVerification: async () => ({ logged: false }) },
});
mock.module('@/lib/verify-dot/directory-lookup', {
  namedExports: { findCompanyByCarrierNumber: async () => directoryResult },
});
mock.module('@/lib/fmcsa/refresh/fetch-carrier', {
  namedExports: {
    fetchFmcsaCarrierByParsed: async () => snapshot,
    formatFmcsaPhysicalAddress: () => null,
  },
});
mock.module('@/lib/fmcsa/refresh/name-search', {
  namedExports: { searchFmcsaCarriersByNameAndStateForVerify: async () => [] },
});
mock.module('@/lib/logging/logger', {
  namedExports: { logger: { info() {}, warn() {}, error() {} } },
});
mock.module('@/components/suggestions/suggest-company-cta', {
  namedExports: { SuggestCompanyCta: () => React.createElement('div', null, 'suggest') },
});
mock.module('@/components/verify-dot/dot-verifier-not-listed-cta', {
  namedExports: { DotVerifierNotListedCta: () => React.createElement('div', null, 'not listed') },
});

const originalFetch = globalThis.fetch;
globalThis.fetch = async () =>
  new Response(JSON.stringify({ content: { carrier: carrierPayload } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const actionModulePromise = import('./verify-dot');
const resultsModulePromise = import('@/components/verify-dot/dot-verifier-results');

function baseSnapshot(raw: Record<string, unknown>): FmcsaCarrierSnapshot {
  return {
    dotNumber: '76235',
    legalName: 'Actual Fallback Carrier',
    allowedToOperate: true,
    authorityActive: false,
    outOfService: false,
    safetyRating: 'Satisfactory',
    complaintsLast12m: 0,
    shipments: 0,
    raw,
  };
}

async function rendered(
  result: Awaited<ReturnType<(typeof import('./verify-dot'))['verifyCarrierNumber']>>,
) {
  const { DotVerifierResults } = await resultsModulePromise;
  return renderToStaticMarkup(
    React.createElement(DotVerifierResults, { result }),
  );
}

test('actual snapshot fallback keeps missing authority unavailable and rendered', async () => {
  process.env.FMCSA_WEB_KEY = 'test-key';
  carrierPayload = {};
  directoryResult = { preview: null };
  snapshot = baseSnapshot({ allowedToOperate: 'Y' });

  const { verifyCarrierNumber } = await actionModulePromise;
  const result = await verifyCarrierNumber({ query: '76235' });
  const html = await rendered(result);

  assert.equal(result.authorityLookup?.status, 'missing');
  assert.equal(result.preview?.authorityStatus, undefined);
  assert.match(html, /FMCSA authority record/i);
  assert.doesNotMatch(html, /Local \/ in-state only/);
});

test('actual fallback preserves common A with contract and broker N', async () => {
  carrierPayload = {};
  directoryResult = { preview: null };
  snapshot = baseSnapshot({
    allowedToOperate: 'Y',
    commonAuthorityStatus: 'A',
    contractAuthorityStatus: 'N',
    brokerAuthorityStatus: 'N',
  });

  const { verifyCarrierNumber } = await actionModulePromise;
  const result = await verifyCarrierNumber({ query: '76235' });
  const html = await rendered(result);

  assert.equal(result.authorityLookup?.status, 'live');
  assert.match(result.preview?.authorityStatus ?? '', /Common: Active/);
  assert.match(result.preview?.authorityStatus ?? '', /Contract: None/);
  assert.match(result.preview?.authorityStatus ?? '', /Broker: None/);
  assert.match(html, /Common: Active/);
  assert.doesNotMatch(html, /Local \/ in-state only/);
});

test('actual fallback renders all-N authority as local-only', async () => {
  carrierPayload = {};
  directoryResult = { preview: null };
  snapshot = baseSnapshot({
    allowedToOperate: 'Y',
    commonAuthorityStatus: 'N',
    contractAuthorityStatus: 'N',
    brokerAuthorityStatus: 'N',
  });

  const { verifyCarrierNumber } = await actionModulePromise;
  const result = await verifyCarrierNumber({ query: '76235' });
  const html = await rendered(result);

  assert.equal(result.authorityLookup?.status, 'not_authorized');
  assert.match(html, /Local \/ in-state only/);
  assert.match(html, /Common: None/);
});

test('actual directory conflict renders live no-authority and preserves live allowed-to-operate', async () => {
  carrierPayload = {
    legalName: 'Actual Fallback Carrier',
    allowedToOperate: 'N',
    commonAuthorityStatus: 'N',
    contractAuthorityStatus: 'N',
    brokerAuthorityStatus: 'N',
  };
  directoryResult = {
    slug: 'actual-fallback-carrier',
    name: 'Actual Fallback Carrier',
    preview: {
      legalName: 'Actual Fallback Carrier',
      authorityStatus: 'Common: Active',
      allowedToOperate: 'Y',
      source: 'directory',
    },
  };
  snapshot = null;

  const { verifyCarrierNumber } = await actionModulePromise;
  const result = await verifyCarrierNumber({ query: '76235' });
  const html = await rendered(result);

  assert.equal(result.authorityLookup?.status, 'live');
  assert.equal(result.preview?.allowedToOperate, 'N');
  assert.match(result.preview?.authorityStatus ?? '', /Common: None/);
  assert.doesNotMatch(result.preview?.authorityStatus ?? '', /Common: Active/);
  assert.match(html, /USDOT not authorized to operate|USDOT registration inactive/);
  assert.doesNotMatch(html, /Authority: Common: Active/);
});

test.after(() => {
  globalThis.fetch = originalFetch;
});
