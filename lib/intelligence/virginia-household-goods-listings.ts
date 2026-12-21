import hhgRecords from '@/data/virginia/va-move-001/hhg-records.json';
import { VIRGINIA_MOVE_SNAPSHOT } from '@/lib/virginia-intelligence/snapshot';
import { decodeListingText, STATE_LISTING_GRAIN, type StateRosterListingModel, type StateRosterRow } from '@/lib/intelligence/state-roster-listing';

type VirginiaListingRecord = {
  name: string;
  source_displayed_authority_number: string | null;
  source_carrier_type: string;
};

const records = hhgRecords as VirginiaListingRecord[];
const roster = VIRGINIA_MOVE_SNAPSHOT.hhg_roster;

if (records.length !== roster.rows) {
  throw new Error('Virginia Household Goods Carrier listings drifted from the accepted extract');
}
if (records.some((row) => row.source_carrier_type !== 'Household goods carrier')) {
  throw new Error('Virginia Household Goods list contains a row that is not a Household goods carrier');
}

function authorityNumber(value: string | null): string {
  const text = (value ?? '').trim();
  return text.length > 0 ? text : 'Blank on the listing';
}

function toRows(source: VirginiaListingRecord[]): StateRosterRow[] {
  return source.map((row) => ({
    name: decodeListingText(row.name),
    identifier: authorityNumber(row.source_displayed_authority_number),
    status: 'Authorized',
    profileHref: null,
  }));
}

export function virginiaHouseholdGoodsListings(): StateRosterListingModel {
  return {
    title: 'Virginia DMV Household Goods Carrier listings',
    path: '/virginia/household-goods',
    listingCount: roster.rows,
    countLabel: 'Household Goods Carrier listings',
    identifierHeading: 'Certificate number',
    rows: toRows(records),
    notes: [
      STATE_LISTING_GRAIN,
      'The legal document is a Household Goods Carrier certificate. The DMV directory prints the certificate field as Permit Number.',
      'Authorized is the directory term on the retrieved list. It is not a statement that insurance was verified on the retrieval date.',
      `Retrieved ${VIRGINIA_MOVE_SNAPSHOT.clocks.authorized_carriers_retrievedAt}. Listing source date is unknown.`,
      'No row in this extract has a Move profile link.',
    ],
    related: [
      { href: '/virginia', label: 'Virginia intelligence' },
      { href: VIRGINIA_MOVE_SNAPSHOT.regulator.auth_url, label: 'DMV Authorized Motor Carriers' },
      { href: '/virginia/property-carriers', label: 'Property Carrier listings' },
    ],
  };
}
