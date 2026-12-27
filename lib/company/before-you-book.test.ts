import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BeforeYouBook } from '@/components/company/before-you-book';
import { buildBeforeYouBook } from '@/lib/company/before-you-book';
import type { Company } from '@/types';

function company(partial: Partial<Company>): Company {
  return {
    id: 'c1',
    slug: 'example-mover',
    name: 'Example Mover',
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

test('matched interstate carrier shows the checklist without a rating', () => {
  const model = buildBeforeYouBook(
    company({
      usdotNumber: '2981076',
      entityType: 'Carrier',
      services: ['Carrier'],
      serviceScope: 'interstate',
      authorityActive: true,
      fmcsaComplaints: 4,
      fmcsaLastChecked: '2026-10-21T00:00:00.000Z',
      powerUnits: 40,
    })
  );
  assert.equal(model.title, 'Before you book');
  assert.equal(model.subtitle, 'Illustrative evidence checklist — not a mover rating');
  assert.equal(model.rows.find((row) => row.id === 'usdot-identity')?.value, 'Matched');
  assert.equal(model.rows.find((row) => row.id === 'hhg-authority')?.value, 'Current record');
  assert.equal(model.rows.find((row) => row.id === 'business-role')?.value, 'Carrier');
  assert.equal(model.rows.find((row) => row.id === 'insurance')?.value, 'Needs confirmation');
  assert.equal(model.rows.find((row) => row.id === 'complaints')?.value, 'Not available');
  const complaintDetail = model.rows.find((row) => row.id === 'complaints')?.detail ?? '';
  assert.match(complaintDetail, /A verified FMCSA complaint count is not available/);
  assert.match(complaintDetail, /Not available is not zero/);
  assert.doesNotMatch(complaintDetail, /not in the stored record/i);
  assert.match(complaintDetail, /40 power units/);
  assert.match(model.rows.find((row) => row.id === 'freshness')?.value ?? '', /2026/);
  for (const row of model.rows) {
    if (row.id === 'freshness') continue;
    assert.ok(row.href?.includes('safer.fmcsa.dot.gov'), row.id);
  }
});

test('missing identity, broker authority, and no complaint record stay unclaimed', () => {
  const model = buildBeforeYouBook(
    company({
      entityType: 'Broker',
      services: ['Broker'],
      authorityActive: true,
      serviceScope: 'interstate',
    })
  );
  assert.equal(model.rows.find((row) => row.id === 'usdot-identity')?.value, 'Not matched');
  assert.equal(model.rows.find((row) => row.id === 'hhg-authority')?.value, 'Unknown');
  assert.match(model.rows.find((row) => row.id === 'hhg-authority')?.detail ?? '', /broker record/i);
  assert.equal(model.rows.find((row) => row.id === 'business-role')?.value, 'Broker');
  assert.equal(model.rows.find((row) => row.id === 'insurance')?.value, 'Needs confirmation');
  assert.equal(model.rows.find((row) => row.id === 'complaints')?.value, 'Unknown');
  assert.equal(model.rows.find((row) => row.id === 'freshness')?.value, 'Refresh date unavailable');
  assert.equal(model.rows.find((row) => row.id === 'insurance')?.value === 'On file', false);
});

test('an uncorroborated identity review is not a match', () => {
  const model = buildBeforeYouBook(
    company({
      usdotNumber: '2981075',
      identifierIntegrity: {
        status: 'source_changed_review_required',
        issueId: 'issue',
        recordId: 'c1',
        observedMc: null,
        observedAt: null,
        observedFingerprint: null,
        disputedMc: '1',
        officialObservedUsdot: '1065394',
        sourceAsOf: '2026-01-01',
        officialObservedMc: '1',
        officialObservedAt: '2026-01-01',
        corroboratedUsdot: null,
        officialUrl: null,
        message: 'review',
      },
    })
  );
  assert.equal(model.rows.find((row) => row.id === 'usdot-identity')?.value, 'Not matched');
});

test('inactive authority is confirm-before-booking, not a current household-goods record', () => {
  const model = buildBeforeYouBook(
    company({
      usdotNumber: '2981076',
      entityType: 'Carrier',
      services: ['Carrier'],
      serviceScope: 'interstate',
      authorityActive: false,
    })
  );
  assert.equal(model.rows.find((row) => row.id === 'hhg-authority')?.value, 'Confirm before booking');
});

test('rendered block uses the exact title and does not rank', () => {
  const html = renderToStaticMarkup(
    React.createElement(BeforeYouBook, {
      company: company({
        usdotNumber: '2981076',
        entityType: 'Carrier',
        services: ['Carrier'],
        serviceScope: 'interstate',
        authorityActive: true,
        fmcsaLastChecked: '2026-10-21T00:00:00.000Z',
      }),
    })
  );
  assert.match(html, /Before you book/);
  assert.match(html, /Illustrative evidence checklist — not a mover rating/);
  assert.match(html, /data-before-you-book/);
  assert.doesNotMatch(html, /safer choice|\/100|grade|ranking|recommended/i);
});
