import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SHOW_SCRAPED_BBB_CONTENT,
  SHOW_STORED_GOOGLE_PLACES_CONTENT,
  bbbCompanySearchUrl,
  contactCompanyFromHeldRecords,
  googleMapsReviewsUrl,
  isGooglePlacesPersistAllowed,
} from './third-party-content';

test('stored Google Places and scraped BBB content stay hidden by default', () => {
  assert.equal(SHOW_STORED_GOOGLE_PLACES_CONTENT, false);
  assert.equal(SHOW_SCRAPED_BBB_CONTENT, false);
});

test('Maps review URL requires a place ID and uses Google official format', () => {
  const href = googleMapsReviewsUrl('American Van Lines', 'ChIJ123abc');
  assert.equal(
    href,
    'https://www.google.com/maps/search/?api=1&query=American%20Van%20Lines&query_place_id=ChIJ123abc'
  );
  assert.equal(googleMapsReviewsUrl('American Van Lines', null), null);
  assert.equal(googleMapsReviewsUrl('American Van Lines', '  '), null);
});

test('BBB link is a name search, not a stored profile', () => {
  assert.equal(
    bbbCompanySearchUrl('Allied Van Lines'),
    'https://www.bbb.org/search?find_text=Allied%20Van%20Lines'
  );
});

test('Google Places persist is off unless ALLOW_GOOGLE_PLACES_PERSIST=true', () => {
  const previous = process.env.ALLOW_GOOGLE_PLACES_PERSIST;
  delete process.env.ALLOW_GOOGLE_PLACES_PERSIST;
  assert.equal(isGooglePlacesPersistAllowed(), false);
  process.env.ALLOW_GOOGLE_PLACES_PERSIST = 'true';
  assert.equal(isGooglePlacesPersistAllowed(), true);
  process.env.ALLOW_GOOGLE_PLACES_PERSIST = '1';
  assert.equal(isGooglePlacesPersistAllowed(), false);
  if (previous === undefined) delete process.env.ALLOW_GOOGLE_PLACES_PERSIST;
  else process.env.ALLOW_GOOGLE_PLACES_PERSIST = previous;
});

test('contact details prefer FMCSA records and skip Google address and phone', () => {
  const contact = contactCompanyFromHeldRecords({
    name: 'Harbor Gate Movers',
    headquarters: 'Savannah, GA',
    physicalAddress: '10 Dock Street, Savannah, GA 31401',
    phone: '(912) 555-0100',
    website: 'https://harborgate.example',
    email: null,
    fmcsaRaw: {
      phyStreet: '400 River Road',
      phyCity: 'Savannah',
      phyState: 'GA',
      phyZipcode: '31401',
      telephone: '9125550199',
    },
    googleData: {
      phone: '(912) 555-0100',
      formatted_address: '10 Dock Street, Savannah, GA 31401',
    },
  });
  assert.equal(contact.phone, '9125550199');
  assert.match(contact.physicalAddress ?? '', /400 River Road/);
  assert.doesNotMatch(contact.physicalAddress ?? '', /Dock Street/);
  assert.equal(contact.website, null);
  assert.equal(contact.email, null);
  assert.equal(contact.businessSuppliedPhone, null);
});

test('contact does not keep stored phone or street that may have come from Places', () => {
  const contact = contactCompanyFromHeldRecords({
    id: 'usdot-1111111',
    name: 'Harbor Gate Movers',
    headquarters: 'Savannah, GA',
    physicalAddress: '10 Dock Street, Savannah, GA 31401',
    phone: '(912) 555-0100',
    website: 'https://harborgate.example',
    email: null,
    fmcsaRaw: null,
    googleData: null,
  });
  assert.equal(contact.phone, null);
  assert.equal(contact.website, null);
  assert.equal(contact.businessSuppliedPhone, null);
  assert.equal(contact.physicalAddress, 'Savannah, GA');
  assert.equal(contact.email, null);
});

test("usdot-4252412 shows the founder-approved FMCSA contact and business-supplied phone", () => {
  const contact = contactCompanyFromHeldRecords({
    id: 'usdot-4252412',
    name: "Al's Professional Moving LLC",
    headquarters: 'Corona, CA',
    physicalAddress: '1 Places Street, Corona, CA 92881',
    phone: '(555) 010-0199',
    website: 'https://maps.google.example/place',
    email: 'places@example.com',
    fmcsaRaw: null,
    googleData: {
      phone: '(555) 010-0199',
      formatted_address: '1 Places Street, Corona, CA 92881',
    },
  });
  assert.equal(contact.phone, '(951) 454-2903');
  assert.equal(contact.physicalAddress, '2438 SWEET RAIN WAY, CORONA, CA 92881');
  assert.equal(contact.website, 'https://alsprofessionalmoving.com/');
  assert.equal(contact.businessSuppliedPhone, '(800) 949-2139');
  assert.equal(contact.email, null);
  assert.equal(contact.phone?.includes('555'), false);
  assert.equal(contact.website?.includes('google'), false);
});
