import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shouldForceIntrastateFromAuthority } from '@/lib/fmcsa/authority-routing';
import { describeAuthorityLoad, safetyRatingLabel } from '@/lib/verify-dot/authority-load';
import { licenseQueryFromSearch } from '@/lib/verify-dot/license-prefill';

const alliedLive = {
  usdotStatus: 'ACTIVE',
  allowedToOperate: 'Y',
  entityType: 'Carrier/Broker',
  authorityStatus: 'Common: Active · Contract: Active · Broker: Active',
};

test('76235 with operating authority loaded does not use the local-only warning', () => {
  const decision = describeAuthorityLoad({
    usdot: '76235',
    preview: alliedLive,
    safetyRating: 'Satisfactory',
    lookupReason: 'ok',
  });
  assert.equal(decision.status, 'live');
  assert.equal(decision.banner.kind, 'none');
  assert.equal(decision.banner.forceLocalFromAuthority, false);
  assert.equal(decision.storedAuthority, null);
  assert.doesNotMatch(`${decision.banner.headline ?? ''} ${decision.banner.detail ?? ''}`, /local \/ in-state only/i);
});

test('76235 with the live lookup missing authority uses the stored snapshot, not local-only', () => {
  const thin = { allowedToOperate: 'Y', usdotStatus: null, authorityStatus: null, entityType: null };
  assert.equal(shouldForceIntrastateFromAuthority(thin), true);

  const decision = describeAuthorityLoad({
    usdot: '76235',
    preview: thin,
    safetyRating: 'S',
    lookupReason: 'no_authority_fields',
  });
  assert.equal(decision.status, 'missing');
  assert.equal(decision.reason, 'no_authority_fields');
  assert.equal(decision.banner.kind, 'authority_unavailable');
  assert.equal(decision.banner.forceLocalFromAuthority, false);
  assert.match(decision.banner.detail ?? '', /couldn't load the current FMCSA authority record/i);
  assert.match(decision.banner.detail ?? '', /not a finding about the company/i);
  assert.doesNotMatch(`${decision.banner.headline} ${decision.banner.detail}`, /local \/ in-state only/i);
  assert.match(decision.storedAuthority?.text ?? '', /Authorized for motor carrier of household goods/);
  assert.match(decision.storedAuthority?.text ?? '', /broker of household goods/);
  assert.equal(decision.storedAuthority?.asOfLabel, 'Dec 21, 2026');
  assert.equal(decision.safetyLabel, 'Satisfactory');
  assert.equal(safetyRatingLabel('S'), 'Satisfactory');
});

test('614506 with the lookup failing uses the American Van Lines stored snapshot', () => {
  const decision = describeAuthorityLoad({
    usdot: '614506',
    preview: { allowedToOperate: 'Y' },
    safetyRating: 'S',
    lookupReason: 'missing_web_key',
  });
  assert.equal(decision.status, 'missing');
  assert.equal(decision.reason, 'missing_web_key');
  assert.equal(decision.banner.kind, 'authority_unavailable');
  assert.doesNotMatch(decision.banner.detail ?? '', /local \/ in-state only/i);
  assert.match(decision.storedAuthority?.text ?? '', /Authorized for motor carrier of household goods/);
  assert.equal(decision.storedAuthority?.asOfLabel, 'Dec 20, 2026');
  assert.equal(decision.safetyLabel, 'Satisfactory');
});

test('an explicit FMCSA Not Authorized record still uses the local-only warning', () => {
  const decision = describeAuthorityLoad({
    usdot: '5550002',
    preview: {
      usdotStatus: 'ACTIVE',
      allowedToOperate: 'Y',
      entityType: 'Carrier',
      authorityStatus: 'Common: None · Contract: None · Broker: None',
    },
    lookupReason: 'ok',
  });
  assert.equal(decision.status, 'not_authorized');
  assert.equal(decision.banner.kind, 'local_only');
  assert.equal(decision.banner.forceLocalFromAuthority, true);
  assert.match(decision.banner.detail ?? '', /local \/ in-state only/i);
  assert.equal(decision.storedAuthority, null);
});

test('unknown authority codes are unavailable, not authorized', () => {
  const decision = describeAuthorityLoad({
    usdot: '5550003',
    preview: {
      usdotStatus: 'ACTIVE',
      allowedToOperate: 'Y',
      commonAuthorityStatus: 'X',
      contractAuthorityStatus: 'X',
      brokerAuthorityStatus: 'X',
      authorityStatus: 'Common: Unknown · Contract: Unknown · Broker: Unknown',
    },
    lookupReason: 'ok',
  });
  assert.equal(decision.status, 'missing');
  assert.equal(decision.banner.kind, 'authority_unavailable');
  assert.doesNotMatch(decision.banner.detail ?? '', /local \/ in-state only/i);
});

test('an inactive USDOT is not treated as a missing authority record', () => {
  const decision = describeAuthorityLoad({
    usdot: '3985620',
    preview: {
      usdotStatus: 'INACTIVE',
      allowedToOperate: 'Y',
      statusCode: 'I',
    },
    lookupReason: 'no_authority_fields',
  });
  assert.equal(decision.status, 'live');
  assert.equal(decision.banner.kind, 'inactive_usdot');
  assert.equal(decision.banner.forceLocalFromAuthority, false);
  assert.equal(decision.storedAuthority, null);
  assert.doesNotMatch(`${decision.banner.headline} ${decision.banner.detail}`, /couldn't load|local \/ in-state only/i);
});

test('a missing FMCSA web key keeps directory authority and records the failure reason', async () => {
  const previous = process.env.FMCSA_WEB_KEY;
  delete process.env.FMCSA_WEB_KEY;
  try {
    const { resolveCarrierPreview } = await import('@/lib/verify-dot/fmcsa');
    const result = await resolveCarrierPreview(
      { type: 'DOT', value: '76235', display: 'DOT 76235' },
      {
        legalName: 'ALLIED VAN LINES INC',
        authorityStatus: 'Common: Active · Contract: Active · Broker: Active',
        safetyRating: 'Satisfactory',
        usdotStatus: 'ACTIVE',
        allowedToOperate: 'Y',
        source: 'directory',
      },
    );
    assert.equal(result.lookup.reason, 'missing_web_key');
    assert.equal(result.preview?.usdotStatus, 'ACTIVE');
    assert.match(result.preview?.authorityStatus ?? '', /Common: Active/);
    assert.equal(result.preview?.safetyRating, 'Satisfactory');
    const decision = describeAuthorityLoad({
      usdot: '76235',
      preview: result.preview,
      safetyRating: result.preview?.safetyRating,
      lookupReason: result.lookup.reason,
    });
    assert.equal(decision.status, 'missing');
    assert.equal(decision.banner.kind, 'authority_unavailable');
    assert.match(decision.banner.detail ?? '', /couldn't load the current FMCSA authority record/i);
    assert.equal(decision.banner.forceLocalFromAuthority, false);
  } finally {
    if (previous === undefined) delete process.env.FMCSA_WEB_KEY;
    else process.env.FMCSA_WEB_KEY = previous;
  }
});

test('?q=76235 is the same license lookup as typing the number', () => {
  assert.equal(licenseQueryFromSearch('?q=76235'), '76235');
  assert.equal(licenseQueryFromSearch('?q=DOT%2076235'), 'DOT 76235');
  assert.equal(licenseQueryFromSearch('?q=MC%2015735'), 'MC 15735');
  assert.equal(licenseQueryFromSearch('?mode=name&q=allied'), null);
  assert.equal(licenseQueryFromSearch('?q='), null);
});
