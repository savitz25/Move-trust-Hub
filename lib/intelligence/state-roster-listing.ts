export const STATE_LISTING_GRAIN =
  'These rows are state listings. A row is one listing on the official state extract. It is not a unique company, not an FMCSA profile, and not a quality ranking.';

export type StateRosterRow = {
  name: string;
  identifier: string;
  status: string;
  profileHref: string | null;
  bulletinDate?: string;
};

export type StateRosterLink = {
  href: string;
  label: string;
};

export type StateRosterListingModel = {
  title: string;
  path: string;
  listingCount: number;
  countLabel: string;
  identifierHeading: string;
  header?: string;
  rows: StateRosterRow[];
  notes: string[];
  related: StateRosterLink[];
};

export function decodeListingText(value: string): string {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'");
}
