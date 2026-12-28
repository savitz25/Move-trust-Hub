import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  buildProfileFactsModel,
  profileFactsSentences,
  selectProfilePeers,
} from './profile-facts-copy';

const carrier = {
  name: 'Allied Van Lines',
  entityType: 'Carrier/Broker',
  services: ['Carrier / Broker'] as string[],
  saferHhgAuditCategory: 'authorized_hhg_mover',
  householdGoodsCargoListed: true,
};

test('confirmed carrier and broker can say household-goods and active authority', () => {
  const { paragraph, schemaDescription } = profileFactsSentences(
    carrier,
    'Carrier / Broker',
    'safer_hhg_audit',
    'A',
    true
  );
  assert.match(paragraph, /Allied Van Lines is a household-goods carrier and broker with active FMCSA authority/);
  assert.match(paragraph, /You decide/);
  assert.match(schemaDescription, /household-goods carrier and broker with active FMCSA authority/);
  assert.doesNotMatch(schemaDescription, /Federally authorized interstate household-goods motor carrier/);
});

test('a broker says household-goods only when that evidence is confirmed', () => {
  const confirmed = profileFactsSentences(
    {
      name: 'Invictus Brokerage LLC',
      entityType: 'Broker',
      services: ['Broker'],
      saferHhgAuditCategory: 'broker_hhg_only',
      householdGoodsCargoListed: null,
    },
    'Broker',
    null,
    'B',
    true
  );
  assert.match(confirmed.paragraph, /household-goods broker with active FMCSA authority/);

  const plain = profileFactsSentences(
    {
      name: 'Invictus Brokerage LLC',
      entityType: 'Broker',
      services: ['Broker'],
      saferHhgAuditCategory: null,
      householdGoodsCargoListed: false,
    },
    'Broker',
    null,
    'B',
    true
  );
  assert.match(plain.paragraph, /is a broker with active FMCSA authority/);
  assert.doesNotMatch(plain.paragraph, /household-goods/);
});

test('group C makes no authority claim and does not say household-goods', () => {
  const { paragraph, schemaDescription } = profileFactsSentences(
    {
      name: 'Immaculate Moving LLC',
      entityType: 'Carrier',
      services: ['Carrier'],
      saferHhgAuditCategory: 'general_freight_only',
      householdGoodsCargoListed: false,
    },
    'Carrier',
    null,
    'C',
    true
  );
  assert.equal(paragraph, 'Immaculate Moving LLC is listed for research. You decide.');
  assert.equal(schemaDescription, 'Immaculate Moving LLC research profile on Move Trust Hub.');
  assert.doesNotMatch(`${paragraph} ${schemaDescription}`, /authority|household-goods|authorized|fmcsa/i);
});

test('an unconfirmed carrier does not say household-goods carrier', () => {
  const { paragraph } = profileFactsSentences(
    {
      name: 'Plain Carrier LLC',
      entityType: 'Carrier',
      services: ['Carrier'],
      saferHhgAuditCategory: null,
      householdGoodsCargoListed: null,
    },
    'Carrier',
    'active_operating_authority',
    'A',
    true
  );
  assert.match(paragraph, /is a carrier with active FMCSA authority/);
  assert.match(paragraph, /Household-goods authority is not confirmed/);
  assert.doesNotMatch(paragraph, /household-goods carrier/);
});

test('peer links are group A, A-Z, at most 6, and skip this company', () => {
  const peers = selectProfilePeers(
    [
      { name: 'Zeta Moving', slug: 'zeta', group: 'A' },
      { name: 'Alpha Moving', slug: 'alpha', group: 'A' },
      { name: 'Self Moving', slug: 'self', group: 'A' },
      { name: 'Broker Co', slug: 'broker', group: 'B' },
      { name: 'Hidden Co', slug: 'hidden', group: 'C' },
      { name: 'Beta Moving', slug: 'beta', group: 'A' },
      { name: 'Mike Moving', slug: 'mike', group: 'A' },
      { name: 'Nova Moving', slug: 'nova', group: 'A' },
      { name: 'Quinn Moving', slug: 'quinn', group: 'A' },
      { name: 'Tara Moving', slug: 'tara', group: 'A' },
    ],
    'self'
  );
  assert.deepEqual(
    peers.map((peer) => peer.slug),
    ['alpha', 'beta', 'mike', 'nova', 'quinn', 'tara']
  );
});

test('complaints stay off the answer model unless a real count is recorded', () => {
  const base = {
    name: 'Count Carrier',
    entityType: 'Carrier',
    services: ['Carrier'],
    usdotNumber: '100200',
    mcNumber: '300',
    fmcsaSafetyRating: 'Satisfactory' as const,
    authorityActive: true,
    outOfService: false,
    fmcsaLastChecked: '2026-12-01T00:00:00.000Z',
    fmcsaRaw: null,
    saferHhgAuditCategory: 'authorized_hhg_mover',
    householdGoodsCargoListed: true,
    fmcsaComplaints: 4,
    fmcsaComplaintsRecorded: false,
  };
  const hidden = buildProfileFactsModel({
    company: base,
    householdGoodsEvidence: 'safer_hhg_audit',
    group: 'A',
  });
  assert.equal(hidden.complaintCount, null);
  assert.equal(hidden.insuranceOnFile, false);

  const shown = buildProfileFactsModel({
    company: {
      ...base,
      complaintEvidence: {
        source: 'fmcsa_complaints_api',
        count: 0,
        retrievedAt: '2026-12-01T00:00:00.000Z',
        failedCheck: false,
      },
    },
    householdGoodsEvidence: 'safer_hhg_audit',
    group: 'A',
  });
  assert.equal(shown.complaintCount, 0);
});

test('facts box lists insurance amounts when filings are on file', () => {
  const facts = buildProfileFactsModel({
    company: {
      name: 'Allied Van Lines',
      entityType: 'Carrier/Broker',
      services: ['Carrier / Broker'],
      usdotNumber: '076235',
      mcNumber: '15735',
      fmcsaSafetyRating: 'Satisfactory',
      authorityActive: true,
      outOfService: false,
      fmcsaLastChecked: '2026-12-01T00:00:00.000Z',
      saferHhgAuditCategory: 'authorized_hhg_mover',
      householdGoodsCargoListed: true,
      fmcsaRaw: {
        dotNumber: '076235',
        bipdInsuranceOnFile: '750',
        cargoInsuranceOnFile: '5',
      },
    },
    householdGoodsEvidence: 'safer_hhg_audit',
    group: 'A',
  });
  assert.equal(facts.insuranceOnFile, true);
  assert.equal(facts.insuranceAmounts, 'liability $750,000 · cargo $5,000');
});

test('the profile hero no longer shows raw field names', () => {
  const source = fs.readFileSync(
    path.join(__dirname, 'company-research-hero.tsx'),
    'utf8'
  );
  assert.equal(source.includes('authority_active'), false);
  assert.equal(source.includes('fmcsa_last_checked'), false);
  assert.equal(source.includes('Stored authority'), false);
});
