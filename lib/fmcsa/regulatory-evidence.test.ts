import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Company } from '@/types';
import { buildBeforeYouBook } from '@/lib/company/before-you-book';
import { researchRole } from '@/lib/company/research-profile';
import { resolveCompanyTypeBadgesFromCompany } from '@/lib/companies/type-badges';
import { authorityFieldsForDisplay, companyForRoleDisplay } from '@/lib/fmcsa/authority-display';
import {
  applyRegulatoryEvidenceToCompany,
  BROKER_ONLY_COVERAGE_COPY,
  coverageCopyForRegulatoryEvidence,
  decodeSafetyRating,
  inactiveUsdotRegistrationLabel,
  resolveRegulatoryEvidence,
  resolveRegulatoryEvidenceFromCompany,
} from '@/lib/fmcsa/regulatory-evidence';
import { companyToMoverEmailData } from '@/lib/emails/mover-details';
import { getLicenseDisplay } from '@/lib/trust/company-display-policy';
import { resolveVerifyDotBannerState } from '@/lib/verify-dot/banner-state';
import { resolveCompanyCoverageDisplay } from '@/lib/map/resolve-company-coverage-display';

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
    isVerified: false,
    lastUpdated: '',
    ...partial,
  };
}

const americanVanLines = company({
  id: 'american-van-lines',
  slug: 'american-van-lines',
  name: 'American Van Lines',
  usdotNumber: '614506',
  mcNumber: '295026',
  entityType: 'Carrier',
  serviceScope: 'intrastate',
  authorityActive: null,
  fmcsaSafetyRating: 'Not Rated',
  fmcsaLastChecked: '2026-11-25T06:01:27.096+00:00',
  fmcsaComplaints: 51,
  fmcsaRaw: {
    dotNumber: 614506,
    legalName: 'AMERICAN VAN LINES INC',
    commonAuthorityStatus: 'A',
    contractAuthorityStatus: 'A',
    brokerAuthorityStatus: 'N',
    safetyRating: 'S',
    totalPowerUnits: 81,
    bipdInsuranceOnFile: '1000',
    cargoInsuranceOnFile: '0',
    carrierOperation: { carrierOperationDesc: 'Interstate' },
    allowedToOperate: 'Y',
  },
});

const ameriSafe = company({
  id: 'amerisafe',
  slug: 'amerisafe-van-lines',
  name: 'Amerisafe Van Lines',
  usdotNumber: '3341650',
  mcNumber: '1066696',
  entityType: 'Carrier',
  serviceScope: 'intrastate',
  authorityActive: true,
  fmcsaSafetyRating: 'Not Rated',
  fmcsaLastChecked: '2026-11-25T06:01:27.567+00:00',
  fmcsaComplaints: 47,
  fmcsaRaw: {
    dotNumber: 3341650,
    legalName: 'AMS MOVING INC',
    dbaName: 'AMERISAFE VANLINES',
    commonAuthorityStatus: 'A',
    contractAuthorityStatus: 'N',
    brokerAuthorityStatus: 'A',
    safetyRating: 'S',
    totalPowerUnits: 6,
    bipdInsuranceOnFile: '750',
    carrierOperation: { carrierOperationDesc: 'Interstate' },
    allowedToOperate: 'Y',
  },
});

const gentleGiant = company({
  id: 'gentle-giant',
  slug: 'gentle-giant-moving',
  name: 'Gentle Giant Moving Company',
  usdotNumber: '373544',
  mcNumber: '228137',
  entityType: 'Carrier',
  serviceScope: 'interstate',
  fmcsaSafetyRating: 'Satisfactory',
  fmcsaLastChecked: '2026-11-25T00:00:00.000Z',
});

const united = company({
  id: 'united',
  slug: 'united-van-lines',
  name: 'United Van Lines',
  usdotNumber: '77949',
  mcNumber: '67234',
  entityType: 'Carrier/Broker',
  serviceScope: 'interstate',
  fmcsaComplaints: 214,
  fmcsaSafetyRating: 'Not Rated',
  fmcsaLastChecked: '2026-11-25T00:00:00.000Z',
  fmcsaRaw: {
    dotNumber: 77949,
    legalName: 'UNITED VAN LINES LLC',
    dbaName: 'UNITED VAN LINES',
    safetyRating: 'S',
    totalPowerUnits: 4731,
    bipdInsuranceOnFile: '5000',
    commonAuthorityStatus: 'A',
    brokerAuthorityStatus: 'A',
    carrierOperation: { carrierOperationDesc: 'Interstate' },
  },
});

const pureBroker = company({
  id: 'broker-1',
  slug: 'example-broker',
  name: 'Example Broker',
  usdotNumber: '5550001',
  mcNumber: '111111',
  entityType: 'Broker',
  serviceScope: 'interstate',
  authorityActive: true,
  fmcsaRaw: {
    dotNumber: 5550001,
    legalName: 'EXAMPLE BROKER LLC',
    commonAuthorityStatus: 'N',
    contractAuthorityStatus: 'N',
    brokerAuthorityStatus: 'A',
    carrierOperation: { carrierOperationDesc: 'Interstate' },
  },
});

const intrastateOnly = company({
  id: 'local-1',
  slug: 'local-only-mover',
  name: 'Local Only Mover',
  usdotNumber: '5550002',
  mcNumber: '',
  entityType: 'Carrier',
  serviceScope: 'intrastate',
  authorityActive: false,
  fmcsaRaw: {
    dotNumber: 5550002,
    legalName: 'LOCAL ONLY MOVER LLC',
    commonAuthorityStatus: 'N',
    contractAuthorityStatus: 'N',
    brokerAuthorityStatus: 'N',
    carrierOperation: { carrierOperationDesc: 'Intrastate' },
    totalPowerUnits: 3,
  },
});

const inactiveUsdot = company({
  id: 'checks-investments',
  slug: '52-checks-investments-llc',
  name: '52 Checks & Investments LLC',
  headquarters: 'Lutz, FL',
  usdotNumber: '3985620',
  mcNumber: '',
  entityType: 'Carrier',
  serviceScope: 'interstate',
  authorityActive: true,
  usdotStatus: 'ACTIVE',
  fmcsaSafetyRating: 'Not Rated',
  fmcsaLastChecked: '2026-11-25T00:00:00.000Z',
  fmcsaRaw: {
    dotNumber: 3985620,
    legalName: '52 CHECKS & INVESTMENTS LLC',
    statusCode: 'I',
    cargoCarried: [],
    allowedToOperate: 'Y',
    carrierOperation: { carrierOperationDesc: 'Interstate' },
  },
});

const inactiveUsdotStaleCommon = company({
  ...inactiveUsdot,
  id: 'checks-investments-stale-common',
  fmcsaRaw: {
    ...(inactiveUsdot.fmcsaRaw ?? {}),
    statusCode: 'INACTIVE',
    allowedToOperate: 'N',
    commonAuthorityStatus: 'A',
    contractAuthorityStatus: 'N',
    brokerAuthorityStatus: 'N',
  },
});

const sparse = company({
  id: 'sparse-1',
  slug: 'sparse-mover',
  name: 'Sparse Mover',
  usdotNumber: '5550003',
  mcNumber: '',
  entityType: null,
  serviceScope: null,
  authorityActive: null,
  fmcsaSafetyRating: 'Not Rated',
  fmcsaLastChecked: null,
  fmcsaRaw: null,
});

type SurfaceFacts = {
  mc: string;
  role: string;
  scope: string | null | undefined;
  safety: string;
  authority: string;
  insurance: string;
  fleet: number | null;
  freshness: string | null;
};

function factsFromResolver(row: Company): SurfaceFacts {
  const evidence = resolveRegulatoryEvidenceFromCompany(row);
  return {
    mc: evidence.mcDigits,
    role: evidence.role,
    scope: evidence.serviceScope,
    safety: evidence.safetyRating,
    authority: evidence.authorityStatusText,
    insurance: evidence.insuranceLabel,
    fleet: evidence.powerUnits,
    freshness: evidence.evidenceAsOfLabel,
  };
}

function factsFromProfile(row: Company): SurfaceFacts {
  const shown = companyForRoleDisplay(row);
  const auth = authorityFieldsForDisplay(row);
  const book = buildBeforeYouBook(row);
  return {
    mc: (auth.mcNumber || shown.mcNumber || '').replace(/\D/g, '').replace(/^0+/, ''),
    role: researchRole(shown.usdotNumber ? shown : row),
    scope: shown.serviceScope,
    safety: resolveRegulatoryEvidenceFromCompany(row).safetyRating,
    authority: auth.statusText,
    insurance: book.rows.find((item) => item.id === 'insurance')?.value ?? '',
    fleet: resolveRegulatoryEvidenceFromCompany(row).powerUnits,
    freshness: book.rows.find((item) => item.id === 'freshness')?.value ?? null,
  };
}

function factsFromBeforeYouBook(row: Company): Pick<SurfaceFacts, 'role' | 'insurance' | 'fleet' | 'freshness'> & { authority: string } {
  const book = buildBeforeYouBook(row);
  const fleetDetail = book.rows.find((item) => item.id === 'complaints')?.detail ?? '';
  const fleetMatch = fleetDetail.match(/([\d,]+) power units/);
  return {
    role: book.rows.find((item) => item.id === 'business-role')?.value ?? '',
    insurance: book.rows.find((item) => item.id === 'insurance')?.value ?? '',
    fleet: fleetMatch ? Number(fleetMatch[1]!.replace(/,/g, '')) : null,
    freshness: book.rows.find((item) => item.id === 'freshness')?.value ?? null,
    authority: book.rows.find((item) => item.id === 'hhg-authority')?.value ?? '',
  };
}

function factsFromCompare(row: Company): Pick<SurfaceFacts, 'mc' | 'safety'> {
  const license = getLicenseDisplay(row);
  return {
    mc: (license.mc ?? row.mcNumber ?? '').replace(/\D/g, '').replace(/^0+/, ''),
    safety: resolveRegulatoryEvidenceFromCompany(row).safetyRating,
  };
}

function factsFromEmail(row: Company): Pick<SurfaceFacts, 'mc' | 'safety'> {
  const email = companyToMoverEmailData(row);
  return {
    mc: email.mcNumber.replace(/\D/g, '').replace(/^0+/, ''),
    safety: email.fmcsaSafetyRating,
  };
}

function factsFromAsk(row: Company): Pick<SurfaceFacts, 'mc' | 'role' | 'authority'> {
  const evidence = resolveRegulatoryEvidence({
    name: row.name,
    usdotNumber: row.usdotNumber,
    mcNumber: row.mcNumber,
    entityType: row.entityType,
    serviceScope: row.serviceScope,
    authorityActive: row.authorityActive,
    fmcsaLastChecked: row.fmcsaLastChecked,
    fmcsaRaw: row.fmcsaRaw ?? null,
    fmcsaLegalName: row.fmcsaLegalName,
  });
  return {
    mc: evidence.mcDigits,
    role: evidence.role,
    authority: evidence.operatingAuthorityText ?? evidence.authorityStatusText,
  };
}

test('American Van Lines resolves interstate HHG authority, fleet, insurance, and safety from snapshot + raw', () => {
  const evidence = resolveRegulatoryEvidenceFromCompany(americanVanLines);
  assert.equal(evidence.mcDigits, '294798');
  assert.equal(evidence.withheldStoredMc, '295026');
  assert.equal(evidence.role, 'Carrier');
  assert.equal(evidence.serviceScope, 'interstate');
  assert.equal(evidence.safetyRating, 'Satisfactory');
  assert.equal(evidence.powerUnits, 81);
  assert.equal(evidence.insuranceLabel, 'On file');
  assert.match(evidence.insuranceDetail, /BIPD insurance on file: \$1,000,000/);
  assert.match(evidence.insuranceDetail, /Nov 25, 2026/);
  assert.doesNotMatch(evidence.insuranceDetail, /Dec 20, 2026/);
  assert.equal(evidence.interstateHhgAuthority, 'current');
  assert.equal(evidence.citeSnapshot, true);
  assert.match(evidence.evidenceAsOfLabel ?? '', /Dec 20, 2026/);

  const applied = applyRegulatoryEvidenceToCompany(americanVanLines);
  assert.equal(applied.mcNumber, '294798');
  assert.equal(applied.serviceScope, 'interstate');
  assert.equal(applied.fmcsaSafetyRating, 'Satisfactory');
  assert.equal(applied.powerUnits, 81);

  const book = factsFromBeforeYouBook(americanVanLines);
  assert.equal(book.role, 'Carrier');
  assert.equal(book.authority, 'Current record');
  assert.equal(book.insurance, 'On file');
  assert.equal(book.fleet, 81);
  assert.match(book.freshness ?? '', /Dec 20, 2026/);

  const profile = factsFromProfile(americanVanLines);
  const resolver = factsFromResolver(americanVanLines);
  assert.equal(profile.mc, resolver.mc);
  assert.equal(profile.role, resolver.role);
  assert.equal(profile.scope, 'interstate');
  assert.equal(factsFromCompare(americanVanLines).mc, '294798');
  assert.equal(factsFromEmail(americanVanLines).mc, '294798');
  assert.equal(factsFromAsk(americanVanLines).mc, '294798');
  assert.doesNotMatch(
    [
      profile.mc,
      factsFromCompare(americanVanLines).mc,
      factsFromEmail(americanVanLines).mc,
      buildBeforeYouBook(americanVanLines).rows.map((row) => row.value + row.detail).join(' '),
    ].join(' '),
    /295026/,
  );
});

test('AmeriSafe Van Lines is Carrier / Broker with interstate scope from fmcsa_raw', () => {
  const evidence = resolveRegulatoryEvidenceFromCompany(ameriSafe);
  assert.equal(evidence.role, 'Carrier / Broker');
  assert.equal(evidence.entityType, 'Carrier/Broker');
  assert.equal(evidence.serviceScope, 'interstate');
  assert.equal(evidence.legalName, 'AMS MOVING INC');
  assert.equal(evidence.dbaName, 'AMERISAFE VANLINES');
  assert.equal(evidence.safetyRating, 'Satisfactory');
  assert.equal(evidence.powerUnits, 6);
  assert.equal(evidence.insuranceLabel, 'On file');
  assert.match(evidence.operatingAuthorityText ?? '', /Common: Active/);
  assert.match(evidence.operatingAuthorityText ?? '', /Broker: Active/);
  assert.equal(evidence.interstateHhgAuthority, 'current');

  const book = factsFromBeforeYouBook(ameriSafe);
  assert.equal(book.role, 'Carrier / Broker');
  assert.equal(book.authority, 'Current record');
  assert.equal(book.insurance, 'On file');
  assert.equal(book.fleet, 6);

  const badges = resolveCompanyTypeBadgesFromCompany(ameriSafe).map((badge) => badge.label);
  assert.ok(badges.includes('Carrier + Broker'));
  assert.equal(badges.includes('Local / Intrastate'), false);

  const ask = factsFromAsk(ameriSafe);
  assert.equal(ask.role, 'Carrier / Broker');
  assert.match(ask.authority, /Broker: Active/);
  assert.equal(researchRole(ameriSafe), 'Carrier / Broker');
});

test('Gentle Giant withheld stale MC-228137 on compare, email, and resolver', () => {
  const evidence = resolveRegulatoryEvidenceFromCompany(gentleGiant);
  assert.equal(evidence.mcDigits, '218762');
  assert.equal(evidence.withheldStoredMc, '228137');
  assert.equal(factsFromCompare(gentleGiant).mc, '218762');
  assert.equal(factsFromEmail(gentleGiant).mc, '218762');
  assert.equal(factsFromAsk(gentleGiant).mc, '218762');
  assert.equal(companyForRoleDisplay(gentleGiant).mcNumber, '218762');
  const summary = [
    factsFromCompare(gentleGiant).mc,
    factsFromEmail(gentleGiant).mc,
    getLicenseDisplay(gentleGiant).mc ?? '',
  ].join(' ');
  assert.doesNotMatch(summary, /228137/);
});

test('United Van Lines shows fleet context next to complaint evidence', () => {
  const evidence = resolveRegulatoryEvidenceFromCompany(united);
  assert.equal(evidence.powerUnits, 4731);
  assert.equal(evidence.safetyRating, 'Satisfactory');
  assert.equal(evidence.role, 'Carrier / Broker');
  const book = buildBeforeYouBook(united);
  assert.equal(book.rows.find((row) => row.id === 'complaints')?.value, 'Not available');
  const complaintDetail = book.rows.find((row) => row.id === 'complaints')?.detail ?? '';
  assert.match(complaintDetail, /A verified FMCSA complaint count is not available/);
  assert.doesNotMatch(complaintDetail, /not in the stored record/i);
  assert.match(complaintDetail, /4,731 power units/);
});

test('pure broker, intrastate-only, and sparse records stay honest', () => {
  const broker = resolveRegulatoryEvidenceFromCompany(pureBroker);
  assert.equal(broker.role, 'Broker');
  assert.equal(broker.interstateHhgAuthority, 'broker_record');
  assert.equal(buildBeforeYouBook(pureBroker).rows.find((row) => row.id === 'business-role')?.value, 'Broker');
  assert.equal(buildBeforeYouBook(pureBroker).rows.find((row) => row.id === 'hhg-authority')?.value, 'Unknown');

  const local = resolveRegulatoryEvidenceFromCompany(intrastateOnly);
  assert.equal(local.serviceScope, 'intrastate');
  assert.equal(local.interstateHhgAuthority, 'not_current');
  assert.equal(local.powerUnits, 3);
  assert.equal(local.insuranceLabel, 'Needs confirmation');

  const empty = resolveRegulatoryEvidenceFromCompany(sparse);
  assert.equal(empty.role, 'Unknown');
  assert.equal(empty.insuranceLabel, 'Needs confirmation');
  assert.equal(empty.powerUnits, null);
  assert.equal(empty.safetyRating, 'Not Rated');
  assert.equal(empty.authorityActive, null);
  const book = buildBeforeYouBook(sparse);
  assert.equal(book.rows.find((row) => row.id === 'insurance')?.value, 'Needs confirmation');
  assert.equal(book.rows.find((row) => row.id === 'freshness')?.value, 'Refresh date unavailable');
  assert.equal(book.rows.find((row) => row.id === 'business-role')?.value, 'Unknown');
  assert.equal(book.rows.find((row) => row.id === 'hhg-authority')?.value, 'Unknown');
});

test('inactive USDOT 3985620 overrides stale active interstate flags', () => {
  for (const row of [inactiveUsdot, inactiveUsdotStaleCommon]) {
    const evidence = resolveRegulatoryEvidenceFromCompany(row);
    assert.equal(evidence.authorityActive, false, row.slug);
    assert.equal(evidence.interstateHhgAuthority, 'inactive', row.slug);
    assert.equal(evidence.interstateHhgAuthorityLabel, 'Inactive', row.slug);
    assert.match(evidence.authorityStatusText, /inactive|not allowed to operate/i, row.slug);
    assert.notEqual(evidence.interstateHhgAuthority, 'current', row.slug);

    const applied = applyRegulatoryEvidenceToCompany(row);
    assert.equal(applied.authorityActive, false, row.slug);
    assert.equal(applied.usdotStatus, 'INACTIVE', row.slug);
    const badges = resolveCompanyTypeBadgesFromCompany(applied).map((badge) => badge.label);
    assert.equal(badges.includes('Interstate Carrier'), false, row.slug);
    assert.equal(inactiveUsdotRegistrationLabel(row.fmcsaRaw), 'Inactive', row.slug);

    const book = buildBeforeYouBook(row);
    assert.equal(book.rows.find((item) => item.id === 'hhg-authority')?.value, 'Inactive', row.slug);
    assert.doesNotMatch(
      `${book.rows.find((item) => item.id === 'hhg-authority')?.value} ${evidence.authorityStatusText}`,
      /Current record|^Active$/i,
    );

    assert.equal(authorityFieldsForDisplay(row).statusText, evidence.authorityStatusText, row.slug);
    assert.equal(factsFromAsk(row).authority, evidence.operatingAuthorityText, row.slug);
    assert.doesNotMatch(factsFromAsk(row).authority, /Common: Active|Contract: Active|Broker: Active/);
  }

  const allowedNo = resolveRegulatoryEvidence({
    usdotNumber: '3985620',
    authorityActive: true,
    serviceScope: 'interstate',
    fmcsaRaw: {
      dotNumber: 3985620,
      statusCode: 'A',
      allowedToOperate: 'NO',
      commonAuthorityStatus: 'A',
      cargoCarried: [],
    },
  });
  assert.equal(allowedNo.authorityActive, false);
  assert.equal(allowedNo.interstateHhgAuthority, 'inactive');
  assert.match(allowedNo.authorityStatusText, /not allowed to operate/i);
  assert.equal(
    inactiveUsdotRegistrationLabel({
      dotNumber: 3985620,
      statusCode: 'A',
      allowedToOperate: 'NO',
    }),
    'Not Authorized',
  );
  const allowedNoApplied = applyRegulatoryEvidenceToCompany(
    company({
      ...inactiveUsdot,
      usdotStatus: 'ACTIVE',
      fmcsaRaw: {
        dotNumber: 3985620,
        statusCode: 'A',
        allowedToOperate: 'N',
        commonAuthorityStatus: 'A',
        cargoCarried: [],
      },
    }),
  );
  assert.equal(allowedNoApplied.usdotStatus, 'INACTIVE');
  assert.equal(
    resolveCompanyTypeBadgesFromCompany(allowedNoApplied)
      .map((badge) => badge.label)
      .includes('Interstate Carrier'),
    false,
  );
});

test('Unsatisfactory and U never decode as Satisfactory', () => {
  assert.equal(decodeSafetyRating('Unsatisfactory'), 'Unsatisfactory');
  assert.equal(decodeSafetyRating('U'), 'Unsatisfactory');
  assert.equal(decodeSafetyRating('Satisfactory'), 'Satisfactory');
  assert.equal(decodeSafetyRating('S'), 'Satisfactory');

  const stored = resolveRegulatoryEvidence({
    usdotNumber: '5550099',
    fmcsaSafetyRating: 'Unsatisfactory',
  });
  assert.equal(stored.safetyRating, 'Unsatisfactory');

  const fromRaw = resolveRegulatoryEvidence({
    usdotNumber: '5550099',
    fmcsaSafetyRating: 'Not Rated',
    fmcsaRaw: { dotNumber: 5550099, safetyRating: 'U' },
  });
  assert.equal(fromRaw.safetyRating, 'Unsatisfactory');
});

test('QCMobile content.carrier belonging to another USDOT is rejected', () => {
  const evidence = resolveRegulatoryEvidence({
    usdotNumber: '1111111',
    mcNumber: '222222',
    fmcsaLegalName: 'PROFILE LEGAL NAME LLC',
    entityType: 'Carrier',
    serviceScope: 'interstate',
    authorityActive: true,
    fmcsaSafetyRating: 'Not Rated',
    powerUnits: 4,
    fmcsaRaw: {
      content: {
        carrier: {
          dotNumber: 9999999,
          legalName: 'WRONG CARRIER INC',
          docketNumber: '888888',
          commonAuthorityStatus: 'A',
          brokerAuthorityStatus: 'A',
          safetyRating: 'S',
          bipdInsuranceOnFile: '750',
          totalPowerUnits: 99,
        },
      },
    },
  });
  assert.equal(evidence.source, 'stored_columns');
  assert.equal(evidence.legalName, 'PROFILE LEGAL NAME LLC');
  assert.equal(evidence.mcDigits, '222222');
  assert.equal(evidence.role, 'Carrier');
  assert.equal(evidence.safetyRating, 'Not Rated');
  assert.equal(evidence.insuranceLabel, 'Needs confirmation');
  assert.equal(evidence.powerUnits, 4);
  assert.doesNotMatch(`${evidence.legalName} ${evidence.mcDigits}`, /WRONG CARRIER|888888/);
});

test('snapshot-backed out-of-service mover is never a current household-goods record', () => {
  const row = company({
    ...americanVanLines,
    outOfService: true,
  });
  const evidence = resolveRegulatoryEvidenceFromCompany(row);
  assert.equal(evidence.citeSnapshot, true);
  assert.equal(evidence.authorityActive, false);
  assert.equal(evidence.interstateHhgAuthority, 'inactive');
  assert.notEqual(evidence.interstateHhgAuthorityLabel, 'Current record');
  const book = buildBeforeYouBook(row);
  assert.notEqual(book.rows.find((item) => item.id === 'hhg-authority')?.value, 'Current record');
  assert.equal(book.rows.find((item) => item.id === 'hhg-authority')?.value, 'Inactive');
});

test('intrastate-only carrier with inactive interstate codes gets a Local badge', () => {
  const row = company({
    id: 'local-carrier',
    slug: 'local-only-carrier',
    name: 'Local Only Carrier',
    usdotNumber: '5550002',
    entityType: 'Carrier',
    serviceScope: 'intrastate',
    authorityActive: false,
    fmcsaRaw: {
      dotNumber: 5550002,
      legalName: 'LOCAL ONLY MOVER LLC',
      commonAuthorityStatus: 'N',
      contractAuthorityStatus: 'N',
      brokerAuthorityStatus: 'N',
      carrierOperation: { carrierOperationDesc: 'Intrastate' },
    },
  });
  const evidence = resolveRegulatoryEvidenceFromCompany(row);
  assert.equal(evidence.serviceScope, 'intrastate');
  assert.notEqual(evidence.interstateHhgAuthority, 'current');
  const badges = resolveCompanyTypeBadgesFromCompany(row).map((badge) => badge.label);
  assert.ok(badges.includes('Local / Intrastate'));
  assert.equal(badges.includes('Interstate Carrier'), false);
});

test('mismatched fmcsa_raw is ignored rather than applied to the wrong USDOT', () => {
  const evidence = resolveRegulatoryEvidence({
    usdotNumber: '1111111',
    mcNumber: '222222',
    entityType: 'Carrier',
    serviceScope: 'interstate',
    authorityActive: true,
    fmcsaRaw: {
      dotNumber: 9999999,
      commonAuthorityStatus: 'A',
      brokerAuthorityStatus: 'A',
      totalPowerUnits: 99,
      bipdInsuranceOnFile: '750',
      safetyRating: 'S',
    },
  });
  assert.equal(evidence.source, 'stored_columns');
  assert.equal(evidence.role, 'Carrier');
  assert.equal(evidence.powerUnits, null);
  assert.equal(evidence.insuranceLabel, 'Needs confirmation');
  assert.equal(evidence.safetyRating, 'Not Rated');
});

test('QCMobile insurance amounts render as dollars, not raw thousands', () => {
  const evidence = resolveRegulatoryEvidence({
    usdotNumber: '5550100',
    fmcsaLastChecked: '2026-11-25T00:00:00.000Z',
    fmcsaRaw: {
      dotNumber: 5550100,
      bipdInsuranceOnFile: 750,
      cargoInsuranceOnFile: 5,
      bondInsuranceOnFile: 75,
    },
  });
  assert.equal(evidence.insuranceLabel, 'On file');
  assert.match(evidence.insuranceDetail, /BIPD insurance on file: \$750,000/);
  assert.match(evidence.insuranceDetail, /Cargo insurance on file: \$5,000/);
  assert.match(evidence.insuranceDetail, /Bond insurance on file: \$75,000/);

  const million = resolveRegulatoryEvidence({
    usdotNumber: '5550101',
    fmcsaRaw: { dotNumber: 5550101, bipdInsuranceOnFile: 1000 },
  });
  assert.match(million.insuranceDetail, /BIPD insurance on file: \$1,000,000/);
  assert.match(million.insuranceDetail, /refresh date not recorded/);
});

test('snapshot-backed insurance cites the fmcsa_raw census clock, not snapshot.asOf', () => {
  const evidence = resolveRegulatoryEvidenceFromCompany(americanVanLines);
  assert.equal(evidence.citeSnapshot, true);
  assert.match(evidence.evidenceAsOfLabel ?? '', /Dec 20, 2026/);
  assert.match(evidence.insuranceDetail, /as of Nov 25, 2026/);
  assert.doesNotMatch(evidence.insuranceDetail, /Dec 20, 2026/);

  const book = buildBeforeYouBook(americanVanLines);
  const insurance = book.rows.find((row) => row.id === 'insurance');
  assert.match(insurance?.detail ?? '', /as of Nov 25, 2026/);
  assert.doesNotMatch(insurance?.detail ?? '', /Dec 20, 2026/);
});

test('cross-surface MC, role, and safety stay aligned for the named movers', () => {
  for (const row of [americanVanLines, ameriSafe, gentleGiant, united]) {
    const resolver = factsFromResolver(row);
    const profile = factsFromProfile(row);
    const compare = factsFromCompare(row);
    const email = factsFromEmail(row);
    const ask = factsFromAsk(row);
    assert.equal(profile.mc, resolver.mc, row.slug);
    assert.equal(compare.mc, resolver.mc, row.slug);
    assert.equal(email.mc, resolver.mc, row.slug);
    assert.equal(ask.mc, resolver.mc, row.slug);
    assert.equal(profile.role, resolver.role, row.slug);
    assert.equal(ask.role, resolver.role, row.slug);
    assert.equal(compare.safety, resolver.safety, row.slug);
    assert.equal(email.safety, resolver.safety, row.slug);
  }
});

test('Verify DOT banner distinguishes inactive USDOT 3985620 from an active intrastate USDOT', () => {
  const inactiveEvidence = resolveRegulatoryEvidenceFromCompany(inactiveUsdot);
  const inactiveBanner = resolveVerifyDotBannerState({
    usdotStatus: 'INACTIVE',
    allowedToOperate: 'Y',
    statusCode: 'I',
    authorityStatus: inactiveEvidence.authorityStatusText,
    entityType: inactiveEvidence.entityType,
    interstateHhgAuthority: inactiveEvidence.interstateHhgAuthority,
  });
  assert.equal(inactiveBanner.kind, 'inactive_usdot');
  assert.equal(inactiveBanner.forceLocalFromAuthority, false);
  assert.doesNotMatch(
    `${inactiveBanner.headline} ${inactiveBanner.detail}`,
    /legitimate local movers|Local \/ in-state only/i,
  );

  const localBanner = resolveVerifyDotBannerState({
    usdotStatus: 'ACTIVE',
    allowedToOperate: 'Y',
    statusCode: 'A',
    authorityStatus: 'Common: None · Contract: None · Broker: None',
    entityType: 'Carrier',
    interstateHhgAuthority: 'intrastate',
  });
  assert.equal(localBanner.kind, 'local_only');
  assert.equal(localBanner.forceLocalFromAuthority, true);
});

test('inactive USDOT service coverage does not claim interstate household-goods authority', () => {
  const evidence = resolveRegulatoryEvidenceFromCompany(inactiveUsdot);
  const coverage = coverageCopyForRegulatoryEvidence(
    'Interstate household-goods authority — confirm origin and destination with this company',
    evidence,
  );
  assert.match(coverage, /USDOT registration inactive/i);
  assert.doesNotMatch(coverage, /Interstate household-goods authority/i);

  const applied = applyRegulatoryEvidenceToCompany({
    ...inactiveUsdot,
    coverage:
      'Interstate household-goods authority — confirm origin and destination with this company' as Company['coverage'],
  });
  assert.equal(applied.coverage, coverage);
  assert.doesNotMatch(String(applied.coverage), /Interstate household-goods authority/i);
  assert.equal(resolveCompanyTypeBadgesFromCompany(applied).length, 0);
});

test('broker-only USDOT 4094266 coverage does not claim interstate household-goods carrier authority', () => {
  const broker = company({
    id: 'ab-moving',
    slug: 'ab-moving-services',
    name: 'Ab Moving Services',
    usdotNumber: '4094266',
    entityType: 'Broker',
    serviceScope: 'interstate',
    authorityActive: true,
    coverage:
      'Interstate household-goods authority — confirm origin and destination with this company' as Company['coverage'],
    fmcsaRaw: {
      dotNumber: 4094266,
      legalName: 'AB MOVING SERVICES',
      statusCode: 'A',
      allowedToOperate: 'Y',
      commonAuthorityStatus: 'N',
      contractAuthorityStatus: 'N',
      brokerAuthorityStatus: 'A',
      carrierOperation: { carrierOperationDesc: 'Interstate' },
    },
  });
  const evidence = resolveRegulatoryEvidenceFromCompany(broker);
  assert.equal(evidence.role, 'Broker');
  const applied = applyRegulatoryEvidenceToCompany(broker);
  assert.equal(applied.coverage, BROKER_ONLY_COVERAGE_COPY);
  assert.doesNotMatch(String(applied.coverage), /Interstate household-goods authority/i);

  const display = resolveCompanyCoverageDisplay({
    coverage: broker.coverage,
    headquarters: 'Miami, FL',
    entityType: evidence.entityType,
    role: evidence.role,
    interstateHhgAuthority: evidence.interstateHhgAuthority,
  });
  assert.equal(display.description, BROKER_ONLY_COVERAGE_COPY);
  assert.doesNotMatch(display.description, /Interstate household-goods authority/i);
});
