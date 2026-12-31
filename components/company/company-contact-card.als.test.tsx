import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { contactCompanyFromHeldRecords } from '@/lib/verification/third-party-content';
import { CompanyContactCard } from './company-contact-card';

Object.assign(globalThis, { React });

test('Al contact card shows the FMCSA phone, address, website, and business-supplied phone', () => {
  const company = contactCompanyFromHeldRecords({
    id: 'usdot-4252412',
    name: "Al's Professional Moving LLC",
    headquarters: 'Corona, CA',
    phone: '(555) 010-0199',
    website: 'https://places.example',
    fmcsaRaw: null,
  });
  const html = renderToStaticMarkup(<CompanyContactCard company={company} />);
  assert.match(html, /\(951\) 454-2903/);
  assert.match(html, /2438 SWEET RAIN WAY, CORONA, CA 92881/);
  assert.match(html, /href="https:\/\/alsprofessionalmoving.com"/);
  assert.match(html, /Business-supplied phone/);
  assert.match(html, /\(800\) 949-2139/);
  assert.equal(html.includes('(555) 010-0199'), false);
  assert.equal(html.includes('places.example'), false);
  assert.equal(html.includes('Limited contact details'), false);
});

test('a different company with empty FMCSA raw does not render stored phone or website', () => {
  const company = contactCompanyFromHeldRecords({
    id: 'usdot-9990001',
    name: 'Other Movers',
    headquarters: 'Dallas, TX',
    phone: '(214) 555-0100',
    website: 'https://othermover.example',
    fmcsaRaw: null,
  });
  const html = renderToStaticMarkup(<CompanyContactCard company={company} />);
  assert.equal(html.includes('(214) 555-0100'), false);
  assert.equal(html.includes('othermover.example'), false);
  assert.equal(html.includes('Business-supplied phone'), false);
  assert.match(html, /Limited contact details/);
  assert.match(html, /Dallas, TX/);
});
