import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { resolveCompanyTypeBadgesFromCompany } from '@/lib/companies/type-badges';
import { resolveRegulatoryEvidenceFromCompany } from '@/lib/fmcsa/regulatory-evidence';
import {
  comparePublicCompaniesByName,
  PUBLIC_COMPANY_KEYS,
  stripPublicReputationScore,
} from './public-company-payload';

test('public company order is name, then id, and ignores the stored score', () => {
  const zebra = { id: 'z', slug: 'zebra', name: 'Zebra Movers', reputationScore: 99 };
  const alpha = { id: 'a', slug: 'alpha', name: 'alpha movers', reputationScore: 1 };
  const alphaLater = { id: 'b', slug: 'alpha-b', name: 'Alpha Movers', reputationScore: 50 };

  const ordered = [zebra, alphaLater, alpha].sort(comparePublicCompaniesByName);
  assert.deepEqual(
    ordered.map((company) => company.id),
    ['a', 'b', 'z']
  );
});

test('public payload keeps the field and replaces a real score with zero', () => {
  const source = { id: 'a', name: 'Alpha', reputationScore: 87 };
  const stripped = stripPublicReputationScore(source);
  assert.equal(stripped.reputationScore, 0);
  assert.equal(source.reputationScore, 87);
  const zero = { reputationScore: 0 };
  const strippedZero = stripPublicReputationScore(zero);
  assert.equal(strippedZero.reputationScore, 0);
  assert.equal('fmcsaRaw' in strippedZero, false);
  assert.equal('ein' in strippedZero, false);
});

test('the public allowlist never includes fmcsaRaw or ein', () => {
  assert.equal((PUBLIC_COMPANY_KEYS as readonly string[]).includes('fmcsaRaw'), false);
  assert.equal((PUBLIC_COMPANY_KEYS as readonly string[]).includes('ein'), false);
});

test('public payload omits the raw FMCSA record and ein', () => {
  const source = {
    id: 'a',
    name: 'Alpha',
    reputationScore: 87,
    usdotNumber: '1002003',
    fmcsaRaw: {
      ein: '12-3456789',
      legalName: 'Alpha Moving Inc',
      phyStreet: '400 River Road',
    },
    ein: '12-3456789',
    secretInternal: 'do-not-send',
  };
  const stripped = stripPublicReputationScore(source);
  assert.equal(stripped.reputationScore, 0);
  assert.equal(stripped.id, 'a');
  assert.equal(stripped.name, 'Alpha');
  assert.equal(stripped.usdotNumber, '1002003');
  assert.equal('fmcsaRaw' in stripped, false);
  assert.equal('ein' in stripped, false);
  assert.equal('secretInternal' in stripped, false);
  const json = JSON.stringify(stripped);
  assert.doesNotMatch(json, /12-3456789/);
  assert.doesNotMatch(json, /fmcsaRaw/);
  assert.doesNotMatch(json, /400 River Road/);
  assert.doesNotMatch(json, /secretInternal/);
});

test('compare snapshots do not copy fmcsaRaw', () => {
  const src = readFileSync('store/compare-store.ts', 'utf8');
  const start = src.indexOf('export function toSnapshot');
  const fn = src.slice(start, src.indexOf('export function ensureCompany'));
  assert.doesNotMatch(fn, /fmcsaRaw/);
});

test('badges and interstateHhgAuthority stay identical after stripping fmcsaRaw', () => {
  const twelveGauge = {
    id: '12-gauge',
    slug: '12-gauge-enterprises-llc',
    name: '12 Gauge Enterprises LLC',
    usdotNumber: '3858041',
    mcNumber: '1408466',
    entityType: 'Carrier',
    serviceScope: 'interstate' as const,
    authorityActive: true,
    usdotStatus: 'ACTIVE' as const,
    reputationScore: 42,
    ein: '12-3456789',
    fmcsaRaw: {
      dotNumber: 3858041,
      legalName: '12 GAUGE ENTERPRISES LLC',
      statusCode: 'I',
      allowedToOperate: 'N',
      commonAuthorityStatus: 'A',
      ein: '12-3456789',
      phyStreet: '400 River Road',
    },
  };
  const brokerFromRaw = {
    id: 'raw-broker',
    slug: 'raw-broker-llc',
    name: 'Raw Broker LLC',
    usdotNumber: '1112223',
    mcNumber: '444555',
    entityType: null,
    services: [],
    authorityActive: true,
    reputationScore: 10,
    ein: '98-7654321',
    fmcsaRaw: {
      dotNumber: 1112223,
      legalName: 'RAW BROKER LLC',
      brokerAuthorityStatus: 'A',
      commonAuthorityStatus: 'N',
      contractAuthorityStatus: 'N',
      carrierOperation: { carrierOperationDesc: 'Interstate' },
      ein: '98-7654321',
    },
  };

  for (const source of [twelveGauge, brokerFromRaw]) {
    const beforeBadges = resolveCompanyTypeBadgesFromCompany(source).map((badge) => ({
      id: badge.id,
      label: badge.label,
    }));
    const beforeAuthority = resolveRegulatoryEvidenceFromCompany(source).interstateHhgAuthority;
    const stripped = stripPublicReputationScore(source);
    const afterBadges = resolveCompanyTypeBadgesFromCompany(stripped).map((badge) => ({
      id: badge.id,
      label: badge.label,
    }));
    const afterAuthority = resolveRegulatoryEvidenceFromCompany(stripped).interstateHhgAuthority;

    assert.deepEqual(afterBadges, beforeBadges, source.name);
    assert.equal(afterAuthority, beforeAuthority, source.name);
    assert.equal('fmcsaRaw' in stripped, false, source.name);
    assert.equal('ein' in stripped, false, source.name);
    const json = JSON.stringify(stripped);
    assert.doesNotMatch(json, /12-3456789|98-7654321/);
    assert.doesNotMatch(json, /fmcsaRaw/);
    assert.doesNotMatch(json, /400 River Road/);
  }

  assert.equal(
    resolveRegulatoryEvidenceFromCompany(twelveGauge).interstateHhgAuthority,
    'inactive',
  );
  assert.equal(
    resolveCompanyTypeBadgesFromCompany(twelveGauge)
      .map((badge) => badge.label)
      .includes('Carrier') ||
      resolveCompanyTypeBadgesFromCompany(twelveGauge)
        .map((badge) => badge.label)
        .includes('Interstate Carrier'),
    false,
  );
});
