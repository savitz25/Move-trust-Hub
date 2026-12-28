import { ExternalLink } from 'lucide-react';
import {
  bbbCompanySearchUrl,
  googleMapsReviewsUrl,
} from '@/lib/verification/third-party-content';

export function GoogleMapsReviewsLink({
  companyName,
  placeId,
  className,
}: {
  companyName: string;
  placeId: string | null | undefined;
  className?: string;
}) {
  const href = googleMapsReviewsUrl(companyName, placeId);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={
        className ??
        'inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline'
      }
    >
      See reviews on Google Maps
      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
    </a>
  );
}

export function BbbSearchLink({
  companyName,
  className,
}: {
  companyName: string;
  className?: string;
}) {
  const name = companyName.trim();
  if (!name) return null;
  return (
    <a
      href={bbbCompanySearchUrl(name)}
      target="_blank"
      rel="noopener noreferrer"
      className={
        className ??
        'inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline'
      }
    >
      Search this company on the BBB
      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
    </a>
  );
}
