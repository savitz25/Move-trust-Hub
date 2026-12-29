import assert from 'node:assert/strict';
import test from 'node:test';
import { extractFmcsaFieldsFromRow } from '@/lib/fmcsa/company-from-row';

const google = {
  status: 'ok',
  rating: 4.8,
  review_count: 120,
  formatted_address: '900 Places Ave, Austin, TX 78701, USA',
  phone: '(512) 555-0199',
};

test('a Google address or phone is not used when FMCSA has none', () => {
  for (const row of [
    { headquarters: 'Austin, TX', google_data: google },
    { headquarters: 'Austin, TX', verification_sources: { google } },
  ]) {
    const fields = extractFmcsaFieldsFromRow(row, []);
    assert.equal(fields.physicalAddress, 'Austin, TX');
    assert.equal(fields.phone, null);
  }
});

test('FMCSA contact details still show', () => {
  const fields = extractFmcsaFieldsFromRow(
    { phone: '(512) 555-0100', physical_address: '1 Carrier Rd, Austin, TX', google_data: google },
    []
  );
  assert.equal(fields.physicalAddress, '1 Carrier Rd, Austin, TX');
  assert.equal(fields.phone, '(512) 555-0100');
});
