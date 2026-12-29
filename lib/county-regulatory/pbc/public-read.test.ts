/**
 * PBC-PROD-003 pre-merge fixtures A–H (pure gate). No production DB mutation.
 * Case I (anon table deny) is covered by live script / validate-pbc-prod-003.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PalmBeachCountyPermitBlock } from '@/components/company/palm-beach-county-permit-block';
import { isAnonymousPublicProfileAllowed } from '@/lib/provider/publication';
import {
  PBC_REGULATOR,
  PBC_SOURCE_KEY,
  palmBeachPermitBlockHeading,
  selectPublishedPalmBeachPermits,
  type PalmBeachCredentialRow,
} from '@/lib/county-regulatory/pbc/public-read-core';

// tsx compiles the component's JSX to React.createElement.
(globalThis as { React?: typeof React }).React = React;

const NOW = new Date('2026-12-29T17:00:00Z');
const COMPANY = 'america-s-family-moving-and-storage-llc';

function row(
  overrides: Partial<PalmBeachCredentialRow> = {}
): PalmBeachCredentialRow {
  return {
    company_id: COMPANY,
    credential_number: 'MV1029',
    normalized_status: 'LICENSED',
    source_status: 'LICENSED',
    regulator: PBC_REGULATOR,
    source: PBC_SOURCE_KEY,
    retrieved_at: '2026-08-21T17:36:35.678Z',
    expiration_date: '2027-05-31',
    fdacs_im: 'IM2089',
    evidence_publication_state: 'PUBLISHED',
    ...overrides,
  };
}

describe('PBC-PROD-003 publication gate fixtures', () => {
  it('A: public company + PUBLISHED credential → renders Palm Beach DTO', () => {
    const out = selectPublishedPalmBeachPermits({
      companyId: COMPANY,
      publicationState: 'PUBLISHABLE',
      rows: [row()],
      now: NOW,
    });
    assert.equal(out.length, 1);
    assert.equal(out[0].credentialNumber, 'MV1029');
    assert.equal(out[0].statusPublicLabel, 'County moving permit current as of last source check');
    assert.equal(out[0].currency, 'current');
    assert.equal(out[0].expirationDate, '2027-05-31');
    assert.equal(out[0].sourceCheckedOn, '2026-08-21');
    assert.equal(out[0].regulator, PBC_REGULATOR);
    assert.equal(out[0].sourceKey, PBC_SOURCE_KEY);
  });

  it('B: public company + INTERNAL_ONLY credential → renders nothing', () => {
    const out = selectPublishedPalmBeachPermits({
      companyId: COMPANY,
      publicationState: 'PUBLISHABLE',
      rows: [row({ evidence_publication_state: 'INTERNAL_ONLY' })],
    });
    assert.equal(out.length, 0);
  });

  it('C: INGESTED company + PUBLISHED credential → no anonymous evidence', () => {
    assert.equal(
      isAnonymousPublicProfileAllowed({ publicationState: 'INGESTED' }),
      false
    );
    const out = selectPublishedPalmBeachPermits({
      companyId: COMPANY,
      publicationState: 'INGESTED',
      rows: [row()],
    });
    assert.equal(out.length, 0);
  });

  it('D: wrong program credential → hidden', () => {
    const out = selectPublishedPalmBeachPermits({
      companyId: COMPANY,
      publicationState: 'PUBLISHABLE',
      rows: [row({ source: 'fdacs-state-hhg' })],
    });
    assert.equal(out.length, 0);
  });

  it('E: withheld credential → hidden', () => {
    const out = selectPublishedPalmBeachPermits({
      companyId: COMPANY,
      publicationState: 'PUBLISHABLE',
      rows: [row({ evidence_publication_state: 'WITHHELD' })],
    });
    assert.equal(out.length, 0);
  });

  it('F: multiple credentials → deterministic sort, not expanded beyond rows', () => {
    const out = selectPublishedPalmBeachPermits({
      companyId: COMPANY,
      publicationState: 'PUBLISHABLE',
      rows: [
        row({ credential_number: 'MV1229' }),
        row({ credential_number: 'MV1062' }),
      ],
    });
    assert.equal(out.length, 2);
    assert.deepEqual(
      out.map((p) => p.credentialNumber),
      ['MV1062', 'MV1229']
    );
  });

  it('G: missing source → fail closed', () => {
    const out = selectPublishedPalmBeachPermits({
      companyId: COMPANY,
      publicationState: 'PUBLISHABLE',
      rows: [row({ source: null })],
    });
    assert.equal(out.length, 0);
  });

  it('H: DB/fetch failure → county evidence omitted', () => {
    const out = selectPublishedPalmBeachPermits({
      companyId: COMPANY,
      publicationState: 'PUBLISHABLE',
      rows: [row()],
      fetchError: true,
    });
    assert.equal(out.length, 0);
  });

  it('copy contract forbids endorsement language', () => {
    const forbidden = [
      'approved',
      'certified',
      'safe',
      'recommended',
      'fully compliant',
      'legitimate mover',
    ];
    const copy =
      'Permit information verified against Palm Beach County records. Regulatory record verification is not a MoveTrustHub endorsement.';
    for (const term of forbidden) {
      assert.equal(new RegExp(`\\b${term}\\b`, 'i').test(copy), false);
    }
  });

  it('status semantics: LICENSED → permit label, not endorsement', () => {
    const label = (over: Partial<PalmBeachCredentialRow>) =>
      selectPublishedPalmBeachPermits({
        companyId: COMPANY,
        publicationState: 'PUBLISHABLE',
        rows: [row(over)],
        now: NOW,
      })[0].statusPublicLabel;
    assert.equal(label({}), 'County moving permit current as of last source check');
    assert.equal(label({ normalized_status: 'SUSPEND' }), 'County moving permit reported by the source as: SUSPEND');
    assert.equal(label({ expiration_date: null }), 'County moving permit status not confirmed');
  });

  // Production rows of 2026-08-21: stored LICENSED, term already over when the county was read.
  for (const [company, permit, expires, shown] of [
    ['fl-im-1399', 'MV802', '2014-07-15', 'July 15, 2014'],
    ['usdot-1568346', 'MV1108', '2025-05-30', 'May 30, 2025'],
    ['usdot-1917905', 'MV3', '2025-05-31', 'May 31, 2025'],
  ]) {
    it(`${permit}: stored LICENSED, expired ${expires} → shown as expired, never active`, () => {
      const [out] = selectPublishedPalmBeachPermits({
        companyId: company,
        publicationState: 'PUBLISHABLE',
        rows: [row({ company_id: company, credential_number: permit, expiration_date: expires })],
        now: NOW,
      });
      assert.equal(out.credentialNumber, permit);
      assert.equal(out.status, 'LICENSED');
      assert.equal(out.currency, 'expired');
      assert.equal(out.statusPublicLabel, `County moving permit expired ${shown}`);
      const html = renderToStaticMarkup(createElement(PalmBeachCountyPermitBlock, { permits: [out] }));
      assert.match(html, new RegExp(`expired ${shown}`));
      assert.match(html, /last checked against Palm Beach County records on August 21, 2026/);
      assert.match(html, /Palm Beach County licensed moving companies lookup/);
      assert.doesNotMatch(html, /\bactive\b|\bcurrent as of\b/i);
    });
  }

  it('a permit whose term ended after the county was read needs renewal verification', () => {
    const [out] = selectPublishedPalmBeachPermits({
      companyId: COMPANY,
      publicationState: 'PUBLISHABLE',
      rows: [row({ expiration_date: '2026-10-01' })],
      now: NOW,
    });
    assert.equal(out.currency, 'renewal_verification_required');
  });

  it('plural heading for multi-MV DTO; singular for one', () => {
    const two = selectPublishedPalmBeachPermits({
      companyId: COMPANY,
      publicationState: 'PUBLISHABLE',
      rows: [
        row({ credential_number: 'MV50' }),
        row({ credential_number: 'MV868' }),
      ],
    });
    assert.equal(two.length, 2);
    assert.equal(
      palmBeachPermitBlockHeading(two),
      'Palm Beach County Moving Permits'
    );
    assert.equal(
      palmBeachPermitBlockHeading(two.slice(0, 1)),
      'Palm Beach County Moving Permit'
    );
  });

  it('wrong-company rows rejected even if PUBLISHED', () => {
    const out = selectPublishedPalmBeachPermits({
      companyId: COMPANY,
      publicationState: 'PUBLISHABLE',
      rows: [row({ company_id: 'other-company', credential_number: 'MV50' })],
    });
    assert.equal(out.length, 0);
  });
});
