import { ReviewHighlights } from '@/components/trust/review-highlights';
import { VerificationTransparency } from '@/components/trust/verification-transparency';

export function CompaniesBelowFold() {
  return (
    <>
      <VerificationTransparency className="mt-10" />
      <ReviewHighlights
        className="py-16 mt-8 border-t"
        compact
        title="Movers with attributed reviews"
        subtitle="Alphabetical sample of movers with an attributed on-site review. Not a score and not a ranking."
      />
    </>
  );
}