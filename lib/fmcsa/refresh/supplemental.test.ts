import assert from 'node:assert/strict';
import test from 'node:test';
import { planFmcsaRawWrite } from '@/lib/fmcsa/complaint-evidence';
import {
  supplementalFromEndpointPayloads,
  type FmcsaSupplemental,
} from '@/lib/fmcsa/refresh/fetch-carrier-core';

const previous: FmcsaSupplemental = {
  cargoCarried: [{ cargoClassDesc: 'Household Goods' }],
  operationClassification: [{ operationClassDesc: 'Auth. For Hire' }],
  authority: [{ authority: 'Common' }],
  oos: [{ oosDate: '2019-01-01' }],
};

function storedCarrier(dot: string): Record<string, unknown> {
  return {
    dotNumber: dot,
    legalName: `Stored ${dot}`,
    allowedToOperate: 'Y',
    commonAuthorityStatus: 'A',
    oosDate: '2019-04-01',
    censusNote: 'kept',
    _supplemental: previous,
  };
}

function fetchedCarrier(dot: string, supplemental: FmcsaSupplemental): Record<string, unknown> {
  return {
    dotNumber: dot,
    legalName: `Fetched ${dot}`,
    allowedToOperate: 'Y',
    phyStreet: '1 Main',
    _supplemental: supplemental,
  };
}

test('a failed supplemental request is marked and is not stored as an empty list', () => {
  const fetched = supplementalFromEndpointPayloads({
    cargoCarried: null,
    operationClassification: {
      content: { operationClassification: [{ operationClassDesc: 'Exempt For Hire' }] },
    },
    authority: { content: { authority: [{ authority: 'Contract' }] } },
    oos: { content: {} },
  });
  assert.equal(Object.hasOwn(fetched, 'cargoCarried'), false);
  assert.equal(fetched.failedRequests?.cargoCarried, true);
  assert.deepEqual(fetched.operationClassification, [{ operationClassDesc: 'Exempt For Hire' }]);
  assert.deepEqual(fetched.authority, [{ authority: 'Contract' }]);
  assert.deepEqual(fetched.oos, []);
  assert.equal(fetched.failedRequests?.oos, undefined);

  const plan = planFmcsaRawWrite(storedCarrier('9001001'), fetchedCarrier('9001001', fetched), null, {
    currentUsdot: '9001001',
    resultingUsdot: '9001001',
  });
  const raw = plan.raw ?? {};
  const supplemental = raw._supplemental as FmcsaSupplemental;
  assert.equal(plan.writeRaw, true);
  assert.equal(plan.droppedStoredCarrier, false);
  assert.deepEqual(supplemental.cargoCarried, previous.cargoCarried);
  assert.equal(supplemental.failedRequests?.cargoCarried, true);
  assert.deepEqual(supplemental.operationClassification, fetched.operationClassification);
  assert.deepEqual(supplemental.authority, fetched.authority);
  assert.deepEqual(supplemental.oos, []);
  assert.equal(supplemental.failedRequests?.operationClassification, undefined);
  assert.equal(supplemental.failedRequests?.authority, undefined);
  assert.equal(supplemental.failedRequests?.oos, undefined);
  assert.equal(raw.phyStreet, '1 Main');
  assert.equal(Object.hasOwn(raw, 'commonAuthorityStatus'), false);
  assert.equal(Object.hasOwn(raw, 'oosDate'), false);
  assert.equal(Object.hasOwn(raw, 'censusNote'), false);
});

test('a successful empty supplemental list replaces the previous list', () => {
  const fetched = supplementalFromEndpointPayloads({
    cargoCarried: { content: { cargoCarried: [] } },
    operationClassification: {
      content: { operationClassification: [{ operationClassDesc: 'Private (Property)' }] },
    },
    authority: { content: { carrierAuthority: { authority: 'Broker' } } },
    oos: { content: { oos: [] } },
  });
  assert.deepEqual(fetched.cargoCarried, []);
  assert.equal(fetched.failedRequests, undefined);
  assert.deepEqual(fetched.authority, [{ authority: 'Broker' }]);

  const plan = planFmcsaRawWrite(storedCarrier('9001001'), fetchedCarrier('9001001', fetched), null, {
    currentUsdot: '9001001',
    resultingUsdot: '9001001',
  });
  const supplemental = (plan.raw ?? {})._supplemental as FmcsaSupplemental;
  assert.deepEqual(supplemental.cargoCarried, []);
  assert.deepEqual(supplemental.oos, []);
  assert.deepEqual(supplemental.operationClassification, [
    { operationClassDesc: 'Private (Property)' },
  ]);
  assert.deepEqual(supplemental.authority, [{ authority: 'Broker' }]);
  assert.equal(supplemental.failedRequests, undefined);
  assert.equal(JSON.stringify(supplemental).includes('Household Goods'), false);
});

test('a changed USDOT drops a failed supplemental list instead of keeping the previous carrier', () => {
  const fetched = supplementalFromEndpointPayloads({
    cargoCarried: null,
    operationClassification: { content: { operationClassification: [] } },
    authority: { content: { authority: [{ authority: 'Broker' }] } },
    oos: null,
  });
  const plan = planFmcsaRawWrite(storedCarrier('1111111'), fetchedCarrier('9001001', fetched), null, {
    currentUsdot: '9001001',
    resultingUsdot: '9001001',
  });
  assert.equal(plan.writeRaw, true);
  assert.equal(plan.droppedStoredCarrier, true);
  const raw = plan.raw ?? {};
  const supplemental = raw._supplemental as FmcsaSupplemental;
  assert.equal(raw.dotNumber, '9001001');
  assert.equal(raw.legalName, 'Fetched 9001001');
  assert.equal(Object.hasOwn(supplemental, 'cargoCarried'), false);
  assert.equal(Object.hasOwn(supplemental, 'oos'), false);
  assert.equal(supplemental.failedRequests?.cargoCarried, true);
  assert.equal(supplemental.failedRequests?.oos, true);
  assert.deepEqual(supplemental.operationClassification, []);
  assert.deepEqual(supplemental.authority, [{ authority: 'Broker' }]);
  assert.equal(JSON.stringify(raw).includes('Household Goods'), false);
  assert.equal(JSON.stringify(raw).includes('2019-01-01'), false);
  assert.equal(Object.hasOwn(raw, 'commonAuthorityStatus'), false);
  assert.equal(Object.hasOwn(raw, 'censusNote'), false);
});
