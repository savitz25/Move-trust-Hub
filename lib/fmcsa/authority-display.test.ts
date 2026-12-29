import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUTHORITY_STATUS_UNKNOWN,
  authorityFieldsForDisplay,
  companyForRoleDisplay,
} from '@/lib/fmcsa/authority-display';
import { bbbProfileMatchesCompany } from '@/lib/fmcsa/bbb-entity-match';

test('American Van Lines uses the SAFER MC and does not keep the stored mismatch', () => {
  const auth = authorityFieldsForDisplay({
    name: 'American Van Lines',
    usdotNumber: '614506',
    mcNumber: '295026',
    serviceScope: 'intrastate',
    authorityActive: null,
    fmcsaLastChecked: null,
  });
  assert.equal(auth.citeSnapshot, true);
  assert.equal(auth.mcNumber, '294798');
  assert.equal(auth.mcFormatted, 'MC-294798');
  assert.equal(auth.withheldStoredMc, '295026');
  assert.equal(auth.suppressIntrastate, true);
  assert.equal(auth.serviceScope, 'interstate');
  assert.equal(auth.entityType, 'Carrier');
  assert.match(auth.statusText, /motor carrier of household goods/i);
  assert.doesNotMatch(auth.statusText, /unknown/i);
  assert.match(auth.saferUrl ?? '', /query_string=614506/);
  assert.match(auth.refreshText, /SAFER snapshot as of Dec 20, 2026/);
  assert.match(auth.refreshText, /not yet recorded/);
  assert.doesNotMatch(`${auth.statusText} ${auth.mcNumber}`, /295026/);
  const shown = companyForRoleDisplay({
    name: 'American Van Lines',
    usdotNumber: '614506',
    mcNumber: 'MC-295026',
    serviceScope: 'intrastate' as const,
    services: ['Local Mover', 'Carrier'],
  });
  assert.equal(shown.mcNumber, '294798');
  assert.equal(shown.serviceScope, 'interstate');
  assert.deepEqual(shown.services, ['Carrier']);
});

test('Gentle Giant replaces the mismatched MC and keeps a carrier role', () => {
  const auth = authorityFieldsForDisplay({
    name: 'Gentle Giant Moving Company',
    usdotNumber: '0373544',
    mcNumber: '228137',
    authorityActive: null,
  });
  assert.equal(auth.mcNumber, '218762');
  assert.equal(auth.withheldStoredMc, '228137');
  assert.equal(auth.entityType, 'Carrier');
  assert.match(auth.saferUrl ?? '', /query_string=373544/);
  assert.match(auth.refreshText, /Dec 21, 2026/);
});

test('Allied, United, and Atlas cite household-goods authority without dropping a matching MC', () => {
  const allied = authorityFieldsForDisplay({ name: 'Allied Van Lines', usdotNumber: '76235', mcNumber: '15735' });
  assert.equal(allied.withheldStoredMc, null);
  assert.equal(allied.mcFormatted, 'MC-15735');
  assert.equal(allied.entityType, 'Carrier/Broker');
  assert.deepEqual(allied.otherDockets, ['FF-9490']);
  assert.match(allied.statusText, /broker of household goods/i);
  assert.match(allied.statusText, /freight forwarder/i);

  const united = authorityFieldsForDisplay({ name: 'United Van Lines', usdotNumber: '077949', mcNumber: 'MC-67234' });
  assert.equal(united.mcNumber, '67234');
  assert.equal(united.withheldStoredMc, null);
  assert.match(united.refreshText, /outdated/i);
  assert.deepEqual(united.otherDockets, ['FF-9300']);

  const atlas = authorityFieldsForDisplay({ name: 'Atlas Van Lines', usdotNumber: '125550', mcNumber: '79658' });
  assert.equal(atlas.withheldStoredMc, null);
  assert.match(atlas.mcFormatted ?? '', /MC-130921/);
  assert.match(atlas.mcFormatted ?? '', /MC-79658/);
  assert.equal(atlas.entityType, 'Carrier/Broker');

  // 001E: the snapshot is Atlas's. An agent on Atlas's USDOT, or a nameless record, cites none of it.
  for (const name of ['A.C. White Transfer & Storage', undefined]) {
    const other = authorityFieldsForDisplay({ name, usdotNumber: '125550', mcNumber: '' });
    assert.equal(other.citeSnapshot, false, String(name));
    assert.doesNotMatch(other.mcFormatted ?? '', /130921|79658/, String(name));
  }
});

test('a profile without a reviewed snapshot stays unknown and keeps its stored MC', () => {
  const auth = authorityFieldsForDisplay({
    usdotNumber: '3244649',
    mcNumber: '123456',
    authorityActive: null,
    fmcsaLastChecked: null,
    serviceScope: 'intrastate',
  });
  assert.equal(auth.citeSnapshot, false);
  assert.equal(auth.statusText, AUTHORITY_STATUS_UNKNOWN);
  assert.equal(auth.mcNumber, '123456');
  assert.equal(auth.withheldStoredMc, null);
  assert.equal(auth.suppressIntrastate, false);
  assert.equal(auth.refreshText, 'FMCSA data not yet refreshed');
  assert.match(auth.saferUrl ?? '', /query_string=3244649/);
  assert.equal(
    companyForRoleDisplay({ usdotNumber: '1065394', mcNumber: '225850' }).mcNumber,
    '225850',
  );
});

test('stored inactive authority is not rewritten into an invented active status', () => {
  const auth = authorityFieldsForDisplay({
    usdotNumber: '9999991',
    authorityActive: false,
    outOfService: false,
  });
  assert.equal(auth.statusText, 'Inactive or revoked');
  const out = authorityFieldsForDisplay({ usdotNumber: '9999992', outOfService: true });
  assert.equal(out.statusText, 'Out-of-service order reported');
});

test('BBB links must name the same business', () => {
  assert.equal(
    bbbProfileMatchesCompany(
      'https://www.bbb.org/us/fl/miami/profile/moving-companies/all-american-van-lines-fl-inc-0633-90035682',
      ['American Van Lines', 'AMERICAN VAN LINES INC'],
    ),
    false,
  );
  assert.equal(
    bbbProfileMatchesCompany(
      'https://www.bbb.org/us/ak/anchorage/profile/moving-companies/alaska-terminals-inc-1296-10510',
      ['Atlas Van Lines', 'ATLAS VAN LINES INC'],
    ),
    false,
  );
  assert.equal(
    bbbProfileMatchesCompany(
      'https://www.bbb.org/us/in/fort-wayne/profile/moving-companies/allied-van-lines-inc-0352-90077878',
      ['Allied Van Lines', 'ALLIED VAN LINES INC'],
    ),
    true,
  );
  assert.equal(
    bbbProfileMatchesCompany(
      'https://www.bbb.org/us/ma/somerville/profile/moving-companies/gentle-giant-moving-company-0021-12345',
      ['Gentle Giant Moving Company', 'GENTLE GIANT INTERSTATE COMPANY LLC'],
    ),
    true,
  );
  assert.equal(bbbProfileMatchesCompany('https://example.com/profile/allied', ['Allied Van Lines']), false);
});
