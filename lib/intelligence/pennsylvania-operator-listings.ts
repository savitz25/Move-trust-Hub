import rosterFile from '@/lib/pennsylvania-intelligence/accepted-roster.json';
import { PENNSYLVANIA_MOVE_SNAPSHOT } from '@/lib/pennsylvania-intelligence/snapshot';
import { decodeListingText, STATE_LISTING_GRAIN, type StateRosterListingModel } from '@/lib/intelligence/state-roster-listing';

type PennsylvaniaRosterRow = {
  utilityCode: string;
  carrierId: string;
  name: string;
  hhgActive: boolean;
};

const rows = (rosterFile as { rows: PennsylvaniaRosterRow[] }).rows;
const roster = PENNSYLVANIA_MOVE_SNAPSHOT.current_hhg_roster;

if (rows.length !== roster.PA_PUC_HHG_DISTINCT_UTILITY_CODES) {
  throw new Error('Pennsylvania operator records drifted from the accepted Utility Code count');
}
if (rows.some((row) => !row.hhgActive)) {
  throw new Error('Pennsylvania operator extract contains a row that is not active on the Household Goods list');
}

function identifier(row: PennsylvaniaRosterRow): string {
  if (row.utilityCode === row.carrierId) return row.utilityCode;
  return `Utility ${row.utilityCode} · Carrier ${row.carrierId}`;
}

export function pennsylvaniaOperatorListings(): StateRosterListingModel {
  return {
    title: 'Pennsylvania PUC Household Goods operator listings',
    path: '/pennsylvania/operators',
    listingCount: roster.PA_PUC_HHG_CARRIER_ROWS,
    countLabel: 'Official operator list rows',
    identifierHeading: 'Utility Code / Carrier ID',
    rows: rows.map((row) => ({
      name: decodeListingText(row.name),
      identifier: identifier(row),
      status: 'Active',
      profileHref: null,
    })),
    notes: [
      STATE_LISTING_GRAIN,
      `The official Household Goods Operators list count is ${roster.PA_PUC_HHG_CARRIER_ROWS} rows. This extract stores ${rows.length} Utility Code records. ${roster.list_duplicate_utility_code_rows} announced list rows repeat a Utility Code and were not stored as separate records.`,
      'Utility Code and Carrier ID are the source identifiers. This page does not rename either one as a license number.',
      `Source list: ${PENNSYLVANIA_MOVE_SNAPSHOT.regulator.list_url}.`,
      'No row in this extract has a Move profile link.',
    ],
    related: [
      { href: '/pennsylvania', label: 'Pennsylvania intelligence' },
      { href: PENNSYLVANIA_MOVE_SNAPSHOT.regulator.list_url, label: 'PA PUC Household Goods operators list' },
    ],
  };
}
