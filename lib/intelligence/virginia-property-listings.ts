import propertyRecords from '@/data/virginia/va-move-001/property-records.json';
import { VIRGINIA_MOVE_SNAPSHOT } from '@/lib/virginia-intelligence/snapshot';
import { decodeListingText, STATE_LISTING_GRAIN, type StateRosterListingModel } from '@/lib/intelligence/state-roster-listing';

type VirginiaPropertyRecord = {
  name: string;
  source_displayed_authority_number: string | null;
  source_carrier_type: string;
};

const records = propertyRecords as VirginiaPropertyRecord[];
const roster = VIRGINIA_MOVE_SNAPSHOT.property_roster;

if (records.length !== roster.rows) {
  throw new Error('Virginia Property Carrier listings drifted from the accepted extract');
}
if (records.some((row) => row.source_carrier_type !== 'Property carrier')) {
  throw new Error('Virginia Property Carrier list contains a row that is not a Property carrier');
}

export function virginiaPropertyCarrierListings(): StateRosterListingModel {
  return {
    title: 'Virginia DMV Property Carrier listings',
    path: '/virginia/property-carriers',
    listingCount: roster.rows,
    countLabel: 'Property Carrier listings',
    identifierHeading: 'Permit number',
    rows: records.map((row) => {
      const text = (row.source_displayed_authority_number ?? '').trim();
      return {
        name: decodeListingText(row.name),
        identifier: text.length > 0 ? text : 'Blank on the listing',
        status: 'Authorized',
        profileHref: null,
      };
    }),
    notes: [
      STATE_LISTING_GRAIN,
      'These are Property Carrier permit listings. A Property Carrier listing is not a Household Goods Carrier certificate and is not labeled here as a moving company.',
      'Authorized is the directory term on the retrieved list. It is not a statement that insurance was verified on the retrieval date.',
      `Retrieved ${VIRGINIA_MOVE_SNAPSHOT.clocks.authorized_carriers_retrievedAt}. Listing source date is unknown.`,
      'No row in this extract has a Move profile link.',
    ],
    related: [
      { href: '/virginia', label: 'Virginia intelligence' },
      { href: VIRGINIA_MOVE_SNAPSHOT.regulator.auth_url, label: 'DMV Authorized Motor Carriers' },
      { href: '/virginia/household-goods', label: 'Household Goods Carrier listings' },
    ],
  };
}
