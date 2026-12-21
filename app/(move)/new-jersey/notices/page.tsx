import { AcquiredRegulatoryRows, type AcquiredRegulatoryRow } from '@/components/intelligence/AcquiredRegulatoryRows';
import { NJ_MOVE_PUBLIC_SNAPSHOT } from '@/lib/state-hhg/nj/public-snapshot';

const rows: AcquiredRegulatoryRow[] = NJ_MOVE_PUBLIC_SNAPSHOT.osm.rows.map((row, index) => ({
  id: `OSM-${row.year}-${String(index + 1).padStart(2, '0')}`,
  name: row.respondent || row.principal || null,
  status: row.novStatus,
  sourceNote: `Official New Jersey Division of Consumer Affairs Operation Safe Move release; ${row.actionType}. A proposed penalty is not a paid fine.`,
  sourceUrl: row.sourceUrl,
  date: row.year,
  location: [row.city, row.county].filter(Boolean).join(', '),
}));

export default function NewJerseyNoticesPage() {
  return (
    <AcquiredRegulatoryRows
      title="New Jersey Operation Safe Move notices"
      description="These are the 34 acquired respondent rows from the official New Jersey Operation Safe Move releases. They remain source-level notice evidence and do not establish a mover roster or a final adjudication."
      disclaimer="A notice of violation is not a final order. These rows are not mover counts."
      rows={rows}
      totalCount={rows.length}
      backHref="/new-jersey"
      backLabel="New Jersey intelligence"
    />
  );
}
