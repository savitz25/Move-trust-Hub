import { AcquiredRegulatoryRows } from '@/components/intelligence/AcquiredRegulatoryRows';
import citations from '@/data/reports/ca-bhgs-19237-citations.json';

type CaliforniaCitationsPageProps = {
  searchParams: Promise<{ status?: string }>;
};

export default async function CaliforniaCitationsPage({ searchParams }: CaliforniaCitationsPageProps) {
  const params = await searchParams;
  const requestedStatus = params.status === 'unlicensed' || params.status === 'cal-t' ? params.status : undefined;
  const status = requestedStatus === 'unlicensed' ? 'UNLICENSED' : requestedStatus === 'cal-t' ? 'CAL-T' : undefined;
  const rows = status ? citations.rows.filter((row) => row.status === status) : citations.rows;

  return (
    <AcquiredRegulatoryRows
      title="California BHGS citations"
      description="These are the 132 acquired California BHGS enforcement rows associated with Business and Professions Code section 19237. The table shows the source-level row evidence without treating it as a mover roster."
      disclaimer="A citation is not a revocation. These rows are not mover counts."
      rows={rows}
      totalCount={citations.rows.length}
      filterLabel={requestedStatus === 'unlicensed' ? 'UNLICENSED' : requestedStatus === 'cal-t' ? 'CAL-T' : undefined}
      backHref="/california"
      backLabel="California intelligence"
    />
  );
}
