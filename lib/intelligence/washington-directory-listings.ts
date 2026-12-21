import directoryFile from '@/lib/washington-intelligence/accepted-directory-results.json';

export const WASHINGTON_DIRECTORY_GRAIN =
  'These are UTC directory results, not unique companies, not FMCSA profiles, and not a ranking.';

export const WASHINGTON_DIRECTORY_PATH = '/washington/directory';
export const WASHINGTON_ACCEPTED_HEADER_COUNT = 284;

type DirectoryRow = {
  resultIndex: number;
  utcId: string;
  name: string;
  dba: string[];
  ubi: string | null;
  usdot: string | null;
  industry: string;
  status: string;
  companyPath: string;
};

type DirectoryPage = {
  headerText: string;
  start: number;
  end: number;
  rowCount: number;
};

type DirectoryFile = {
  source: {
    url: string;
    retrievedAt: string;
    headerTotal: number;
    acceptedHeaderCount: number;
    acceptedHeaderText: string;
    acceptedHeaderRetrievedAt: string;
    pages: DirectoryPage[];
  };
  rows: DirectoryRow[];
};

const directory = directoryFile as DirectoryFile;

function sameList(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function assertDirectory(): void {
  const { source, rows } = directory;
  if (source.acceptedHeaderCount !== WASHINGTON_ACCEPTED_HEADER_COUNT) {
    throw new Error('Washington accepted directory header count drifted');
  }
  if (rows.length !== source.headerTotal) {
    throw new Error('Washington directory rows do not match the recollection header');
  }
  let nextStart = 1;
  for (const page of source.pages) {
    if (page.start !== nextStart || page.rowCount !== page.end - page.start + 1) {
      throw new Error('Washington directory pages do not cover the header range');
    }
    nextStart = page.end + 1;
  }
  if (nextStart - 1 !== source.headerTotal) {
    throw new Error('Washington directory pages stop before the header total');
  }
  if (rows.some((row) => row.status !== 'Active' || row.industry !== 'Household Goods Carriers')) {
    throw new Error('Washington directory extract contains a row outside the Active household-goods filter');
  }
  if (rows.some((row) => !row.name.trim() || !/^\d+$/.test(row.utcId) || !/^\/company\/\d+$/.test(row.companyPath))) {
    throw new Error('Washington directory row is missing a name, UTC ID, or company path');
  }
  if (new Set(rows.map((row) => row.resultIndex)).size !== rows.length) {
    throw new Error('Washington directory result indexes are not unique');
  }
  const groups = new Map<string, DirectoryRow[]>();
  for (const row of rows) {
    const group = groups.get(row.utcId) ?? [];
    group.push(row);
    groups.set(row.utcId, group);
  }
  for (const group of groups.values()) {
    if (group.length === 1) continue;
    if (group.length !== 2) throw new Error('Washington directory UTC ID appears more than twice');
    const [first, second] = group;
    const sameRecord = first.name === second.name
      && first.ubi === second.ubi
      && first.companyPath === second.companyPath
      && first.status === second.status
      && sameList(first.dba, second.dba);
    if (!sameRecord || first.usdot === second.usdot) {
      throw new Error('Repeated Washington UTC ID is not a second USDOT on the same directory record');
    }
  }
}

assertDirectory();

export type WashingtonDirectoryListing = ReturnType<typeof washingtonDirectoryListing>;

export function washingtonDirectoryListing() {
  const utcIds = new Set(directory.rows.map((row) => row.utcId));
  const pages = directory.source.pages;
  return {
    title: 'Washington UTC active household-goods directory results',
    path: WASHINGTON_DIRECTORY_PATH,
    grain: WASHINGTON_DIRECTORY_GRAIN,
    listingCount: directory.rows.length,
    acceptedHeaderCount: directory.source.acceptedHeaderCount,
    distinctUtcIds: utcIds.size,
    pairedUtcIds: directory.rows.length - utcIds.size,
    retrievedOn: directory.source.retrievedAt.slice(0, 10),
    acceptedRetrievedOn: directory.source.acceptedHeaderRetrievedAt.slice(0, 10),
    acceptedHeaderText: directory.source.acceptedHeaderText,
    firstHeaderText: pages[0].headerText,
    lastHeaderText: pages[pages.length - 1].headerText,
    sourceUrl: directory.source.url,
    rows: directory.rows,
  };
}
