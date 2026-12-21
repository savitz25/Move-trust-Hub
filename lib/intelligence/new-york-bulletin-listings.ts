import bulletinFile from '@/data/new-york/ny-move-001/bulletin-observations.json';
import { NEW_YORK_MOVE_SNAPSHOT } from '@/lib/new-york-intelligence/snapshot';
import type { StateRosterListingModel } from '@/lib/intelligence/state-roster-listing';

export const NY_BULLETIN_OBSERVATION_HEADER =
  'These rows are bulletin application observations. A row is one household-goods application printed in a NYSDOT Weekly Bulletin. It is not a current authorized mover, not a unique company, not an FMCSA profile, and not a ranking.';

type BulletinObservation = {
  bulletinDate: string;
  caseNumber: string;
  applicant: string;
  applicationType: string;
};

const extract = bulletinFile as {
  source: string;
  archiveUrl: string;
  windowStart: string;
  windowEnd: string;
  issuesAcquired: number;
  sourcePdfSha256Matched: number;
  retrievedAt: string;
  rows: BulletinObservation[];
};

const bulletin = NEW_YORK_MOVE_SNAPSHOT.bulletin_2026;
const allowedTypes = new Set(['New Service', 'Extension', 'Transfer of Authority']);

if (extract.issuesAcquired !== bulletin.issues || extract.sourcePdfSha256Matched !== bulletin.issues) {
  throw new Error('New York bulletin re-collection did not cover every stored issue');
}
if (extract.rows.length !== 27) {
  throw new Error('New York bulletin re-collection must stay at the 27 household-goods applications read from the 36 PDFs');
}
if (extract.rows.some((row) => !row.applicant || !row.caseNumber || !row.bulletinDate || !allowedTypes.has(row.applicationType))) {
  throw new Error('New York bulletin row is missing a date, case number, applicant, or printed application type');
}

export function newYorkBulletinListings(): StateRosterListingModel {
  const homepageCount = bulletin.hhgApplicationObservations;
  return {
    title: 'NYSDOT 2026 household-goods bulletin application observations',
    path: '/new-york/bulletin',
    header: NY_BULLETIN_OBSERVATION_HEADER,
    listingCount: extract.rows.length,
    countLabel: 'Household-goods application observations re-collected from the 36-bulletin snapshot',
    identifierHeading: 'Case number',
    rows: extract.rows.map((row) => ({
      bulletinDate: row.bulletinDate,
      name: row.applicant,
      identifier: row.caseNumber,
      status: row.applicationType,
      profileHref: null,
    })),
    notes: [
      `The homepage card shows ${homepageCount} household-goods application observations. A prior count of 108 included every application block in these ${extract.issuesAcquired} bulletins whose text contains the words household goods, including blocks that read Property, except household goods. This table lists the ${extract.rows.length} applications whose details state household goods. All ${extract.sourcePdfSha256Matched} original PDF files match the stored census SHA-256 values.`,
      `The snapshot window is ${extract.windowStart} through ${extract.windowEnd}. These files were re-read on ${extract.retrievedAt}.`,
      'The status column is the application type printed under Details of Application. The bulletin does not print a granted or denied decision.',
      'Case 43527 and case 43561 each appear in two bulletins. Both observations are listed. A repeated case number is the same case printed again.',
      'No row in this extract has a Move profile link.',
      'Later 2026 bulletins, after 2026-09-09, are outside this snapshot and are not in this table.',
    ],
    related: [
      { href: '/new-york', label: 'New York intelligence' },
      { href: extract.archiveUrl, label: 'NYSDOT Weekly Bulletin of Motor Carrier Applications' },
    ],
  };
}
