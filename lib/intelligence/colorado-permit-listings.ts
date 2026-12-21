import permitRecords from '@/data/colorado/co-move-001/permit-records.json';
import { COLORADO_MOVE_SNAPSHOT } from '@/lib/colorado-intelligence/snapshot';
import { STATE_LISTING_GRAIN, type StateRosterListingModel } from '@/lib/intelligence/state-roster-listing';

type ColoradoPermitRecord = {
  permitNumber: string;
  status: string;
  usdot: string | null;
  mc: string | null;
};

const records = (permitRecords as { records: ColoradoPermitRecord[] }).records;
const classes = COLORADO_MOVE_SNAPSHOT.status_classes.classes;

function rowsFor(status: string): ColoradoPermitRecord[] {
  return records.filter((row) => row.status === status);
}

const activeRows = rowsFor('ACTIVE');
const revokedRows = rowsFor('REVOKED');
const suspendedRows = rowsFor('SUSPENDED');

if (activeRows.length !== classes.ACTIVE.extracted_distinct || activeRows.length !== classes.ACTIVE.official_total) {
  throw new Error('Colorado active permit listings drifted from the accepted extract');
}
if (revokedRows.length !== classes.REVOKED.extracted_distinct) {
  throw new Error('Colorado revoked permit listings drifted from the accepted extract');
}
if (suspendedRows.length !== classes.SUSPENDED.extracted_distinct || suspendedRows.length !== classes.SUSPENDED.official_total) {
  throw new Error('Colorado suspended permit listings drifted from the accepted extract');
}
if (records.some((row) => row.usdot || row.mc)) {
  throw new Error('Colorado OPR extract published a USDOT or MC value; profile links need an exact review');
}

const pdfUrl = COLORADO_MOVE_SNAPSHOT.source.pdf_url;
const nameNote = 'Not in the accepted extract';

function modelFor(
  status: 'ACTIVE' | 'REVOKED' | 'SUSPENDED',
  rows: ColoradoPermitRecord[],
  path: string,
  title: string,
  countLabel: string,
  listingCount: number,
  extraNote: string | null,
): StateRosterListingModel {
  return {
    title,
    path,
    listingCount,
    countLabel,
    identifierHeading: 'Permit number',
    rows: rows.map((row) => ({
      name: nameNote,
      identifier: row.permitNumber,
      status: row.status,
      profileHref: null,
    })),
    notes: [
      STATE_LISTING_GRAIN,
      'Carrier names are printed on the official OPR PDF. This accepted extract publishes the permit number and status. It does not publish a carrier name, a USDOT, or an MC number.',
      `Source PDF: ${pdfUrl}. Source publication date ${COLORADO_MOVE_SNAPSHOT.source.source_publication_date}.`,
      ...(extraNote ? [extraNote] : []),
      'No row in this extract has a Move profile link.',
    ],
    related: [
      { href: '/colorado', label: 'Colorado intelligence' },
      { href: '/colorado/permits', label: 'Active listings' },
      { href: '/colorado/permits?status=revoked', label: 'Revoked listings' },
      { href: '/colorado/permits?status=suspended', label: 'Suspended listings' },
    ],
  };
}

export type ColoradoPermitListingStatus = 'active' | 'revoked' | 'suspended' | 'unknown';

export function parseColoradoPermitListingStatus(raw: string | undefined): ColoradoPermitListingStatus {
  if (!raw || raw === 'active') return 'active';
  if (raw === 'revoked' || raw === 'suspended') return raw;
  return 'unknown';
}

export function coloradoPermitListing(status: Exclude<ColoradoPermitListingStatus, 'unknown'>): StateRosterListingModel {
  if (status === 'revoked') {
    return modelFor(
      'REVOKED',
      revokedRows,
      '/colorado/permits?status=revoked',
      'Colorado PUC revoked household-goods permit listings',
      'Official revoked listing rows',
      classes.REVOKED.official_total,
      `The official REVOKED total is ${classes.REVOKED.official_total} listing rows. This extract stores ${revokedRows.length} distinct permit numbers. Two listing rows repeat a permit number and were not stored again.`,
    );
  }
  if (status === 'suspended') {
    return modelFor(
      'SUSPENDED',
      suspendedRows,
      '/colorado/permits?status=suspended',
      'Colorado PUC suspended household-goods permit listings',
      'Suspended permit listings',
      classes.SUSPENDED.official_total,
      'Suspended on this list is a source status. It is not a permanent revocation.',
    );
  }
  return modelFor(
    'ACTIVE',
    activeRows,
    '/colorado/permits',
    'Colorado PUC active household-goods permit listings',
    'Active permit listings',
    classes.ACTIVE.official_total,
    null,
  );
}

export function coloradoUnknownPermitListing(): StateRosterListingModel {
  return {
    title: 'Colorado PUC household-goods permit listings',
    path: '/colorado/permits',
    listingCount: 0,
    countLabel: 'Listings for this status query',
    identifierHeading: 'Permit number',
    rows: [],
    notes: [
      STATE_LISTING_GRAIN,
      'This status query is not one of the acquired Colorado lists. The acquired lists are active, revoked, and suspended.',
    ],
    related: [
      { href: '/colorado', label: 'Colorado intelligence' },
      { href: '/colorado/permits', label: 'Active listings' },
      { href: '/colorado/permits?status=revoked', label: 'Revoked listings' },
      { href: '/colorado/permits?status=suspended', label: 'Suspended listings' },
    ],
  };
}
