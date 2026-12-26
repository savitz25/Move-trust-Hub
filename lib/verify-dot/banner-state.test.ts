import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Company } from '@/types';
import { resolveRegulatoryEvidenceFromCompany } from '@/lib/fmcsa/regulatory-evidence';
import { resolveVerifyDotBannerState } from '@/lib/verify-dot/banner-state';

function company(partial: Partial<Company>): Company {
  return {
    id: partial.id ?? 'c1',
    slug: partial.slug ?? 'example-mover',
    name: partial.name ?? 'Example Mover',
    shortDescription: '',
    description: '',
    foundedYear: 0,
    headquarters: '',
    website: '',
    usdotNumber: '',
    mcNumber: '',
    fmcsaSafetyRating: 'Not Rated',
    fmcsaComplaints: 0,
    fmcsaShipments: 0,
    bbbRating: 'NR',
    bbbAccredited: false,
    overallRating: 0,
    reviewCount: 0,
    reputationScore: 0,
    yearsInBusiness: 0,
    avgPricePerMove: 0,
    priceRange: '',
    coverage: 'Continental US',
    services: [],
    specialties: [],
    ratingBreakdown: { fiveStar: 0, fourStar: 0, threeStar: 0, twoStar: 0, oneStar: 0 },
    isVerified: true,
    lastUpdated: '',
    ...partial,
  };
}

test('Verify DOT banner warns on inactive USDOT 3985620 instead of local-only reassurance', () => {
  const inactive = company({
    id: 'checks-investments',
    slug: '52-checks-investments-llc',
    name: '52 Checks & Investments LLC',
    usdotNumber: '3985620',
    entityType: 'Carrier',
    serviceScope: 'interstate',
    authorityActive: true,
    usdotStatus: 'ACTIVE',
    fmcsaRaw: {
      dotNumber: 3985620,
      legalName: '52 CHECKS & INVESTMENTS LLC',
      statusCode: 'I',
      allowedToOperate: 'Y',
      carrierOperation: { carrierOperationDesc: 'Interstate' },
    },
  });
  const evidence = resolveRegulatoryEvidenceFromCompany(inactive);
  assert.equal(evidence.interstateHhgAuthority, 'inactive');

  const banner = resolveVerifyDotBannerState({
    usdotStatus: 'INACTIVE',
    allowedToOperate: 'Y',
    statusCode: 'I',
    authorityStatus: evidence.authorityStatusText,
    entityType: evidence.entityType,
    interstateHhgAuthority: evidence.interstateHhgAuthority,
  });

  assert.equal(banner.kind, 'inactive_usdot');
  assert.equal(banner.forceLocalFromAuthority, false);
  assert.equal(banner.inactiveWarning, true);
  assert.match(banner.headline ?? '', /inactive|not authorized/i);
  assert.doesNotMatch(`${banner.headline} ${banner.detail}`, /legitimate local movers|local \/ in-state only/i);
});

test('Verify DOT banner keeps local-only reassurance for an active intrastate USDOT', () => {
  const local = company({
    id: 'local-1',
    slug: 'local-only-mover',
    name: 'Local Only Mover',
    usdotNumber: '5550002',
    entityType: 'Carrier',
    serviceScope: 'intrastate',
    authorityActive: false,
    usdotStatus: 'ACTIVE',
    fmcsaRaw: {
      dotNumber: 5550002,
      legalName: 'LOCAL ONLY MOVER LLC',
      statusCode: 'A',
      allowedToOperate: 'Y',
      commonAuthorityStatus: 'N',
      contractAuthorityStatus: 'N',
      brokerAuthorityStatus: 'N',
      carrierOperation: { carrierOperationDesc: 'Intrastate' },
    },
  });
  const evidence = resolveRegulatoryEvidenceFromCompany(local);
  assert.notEqual(evidence.interstateHhgAuthority, 'inactive');

  const banner = resolveVerifyDotBannerState({
    usdotStatus: 'ACTIVE',
    allowedToOperate: 'Y',
    statusCode: 'A',
    authorityStatus: 'Common: None · Contract: None · Broker: None',
    entityType: 'Carrier',
    interstateHhgAuthority: evidence.interstateHhgAuthority,
  });

  assert.equal(banner.kind, 'local_only');
  assert.equal(banner.forceLocalFromAuthority, true);
  assert.equal(banner.inactiveWarning, false);
  assert.match(banner.detail ?? '', /legitimate local movers/i);
});
