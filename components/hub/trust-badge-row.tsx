import Link from 'next/link';
import { Shield, ExternalLink } from 'lucide-react';
import { getHubConfig } from '@/lib/hub/config';
import type { HubId } from '@/lib/hub/types';
import { methodologyHref } from '@/lib/trust/methodology-paths';

type TrustBadgeRowProps = {
  hub: HubId;
  className?: string;
};

const HUB_BADGES: Record<HubId, { label: string; detail: string; href?: string }[]> = {
  move: [
    {
      label: 'FMCSA records',
      detail:
        'USDOT and MC numbers are shown when a matched FMCSA record confirms them. A listing is not itself a license.',
      href: '/resources/fmcsa',
    },
    {
      label: 'How we check movers',
      detail: 'USDOT, active authority, insurance, and out-of-service checks — curated, not scraped',
      href: '/about/methodology#how-we-vet',
    },
    {
      label: 'No proprietary score',
      detail: 'FMCSA records are shown. Moderated community reviews are separate. There is no TrustHub score and no paid ranking. Third-party review text is not republished.',
      href: methodologyHref('vetting'),
    },
    { label: 'Verify Yourself', detail: 'Confirm licensing on FMCSA.gov before booking', href: '/verify-dot' },
  ],
  lender: [
    { label: 'NMLS record checked', detail: 'License checks via NMLS Consumer Access' },
    { label: 'FDIC BankFind sourced', detail: 'Bank data checked against FDIC records' },
    { label: 'CFPB Data', detail: 'Complaint transparency from public CFPB records' },
  ],
  insurance: [
    { label: 'DOI license checked', detail: 'State Department of Insurance license checks' },
    { label: 'NAIC Standards', detail: 'Aligned with national insurance oversight' },
  ],
};

export function TrustBadgeRow({ hub, className }: TrustBadgeRowProps) {
  const config = getHubConfig(hub);
  const badges = HUB_BADGES[hub];

  return (
    <section
      className={className ?? 'border-y bg-muted/20 py-6'}
      aria-label={`${config.siteName} trust signals`}
    >
      <div className="container mx-auto px-4">
        <p className="mb-3 text-center text-xs text-muted-foreground md:text-left">
          {hub === 'move'
            ? 'FMCSA licenses movers for interstate (state-to-state) moves. Research tools and curated listings — not a raw scrape.'
            : hub === 'lender'
              ? 'Transparent lender data you can actually trust.'
              : 'Licensed agents, plain-language guides, and clear comparisons.'}
        </p>
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            {badges.map((badge) => {
              const inner = (
                <>
                  <Shield className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                  <span className="font-medium">{badge.label}</span>
                </>
              );
              return badge.href ? (
                <Link
                  key={badge.label}
                  href={badge.href}
                  className="inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1.5 text-sm hover:border-primary/40 transition-colors"
                  title={badge.detail}
                >
                  {inner}
                </Link>
              ) : (
                <div
                  key={badge.label}
                  className="inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1.5 text-sm"
                  title={badge.detail}
                >
                  {inner}
                </div>
              );
            })}
          </div>
          {config.verifyAuthority && (
            <Link
              href={config.verifyAuthority.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              Verify via {config.verifyAuthority.label}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
