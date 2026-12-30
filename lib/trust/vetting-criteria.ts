/**
 * Public mover checking criteria — what we actually check before listing.
 * Keep factual; only claim filters the product applies.
 */
export type VettingCriterion = {
  id: string;
  title: string;
  detail: string;
};

/** Canonical public explainer (hash matches METHODOLOGY_ANCHORS.vetting). */
export const HOW_WE_VET_HREF = '/about/methodology#how-we-vet';

export const MOVER_VETTING_CRITERIA: readonly VettingCriterion[] = [
  {
    id: 'usdot-mc',
    title: 'Valid USDOT and MC numbers',
    detail:
      'We require a real USDOT number that passes format checks. Placeholder, sequential, or fabricated numbers are excluded from the public directory.',
  },
  {
    id: 'authority',
    title: 'Active operating authority',
    detail:
      'For directory listings we confirm the carrier shows active interstate authority in public FMCSA SAFER data (not revoked or inactive).',
  },
  {
    id: 'insurance',
    title: 'Insurance on file (FMCSA)',
    detail:
      'Interstate authority generally requires cargo and liability insurance on file with FMCSA. We surface safety/authority status from SAFER so you can re-check before booking.',
  },
  {
    id: 'out-of-service',
    title: 'No active federal out-of-service order',
    detail:
      'Carriers flagged out of service or with critical authority alerts are not presented as having a current FMCSA record check. Serious SAFER flags are highlighted when we detect them. Out-of-service status stays visible in the public record. We do not rank movers.',
  },
  {
    id: 'locality',
    title: 'Honest Local vs Regional labels',
    detail:
      '“Local / Intrastate” requires HQ near the county (about 50 miles when measurable), seat/name match, or true in-state intrastate scope — not merely same-state headquarters. Distant same-state operators are labeled Regional. Entity role is separate: Interstate Carrier vs Broker (brokers arrange transportation; they do not haul as the motor carrier unless they also hold carrier authority).',
  },
  {
    id: 'curated-not-scraped',
    title: 'Curated listings — not a raw scrape',
    detail:
      'We do not dump every name from public web scrapes. Listings must pass license checks; many region placeholders and generated template IDs are filtered out of the public directory.',
  },
  {
    id: 'reviews',
    title: 'Community reviews kept separate',
    detail:
      'Moderated community reviews are read by our team before they appear. Third-party review text is not republished, and it is not mixed into those community reviews.',
  },
] as const;

export const HOW_WE_VET_LABEL = 'See how we research movers';

export const HOW_WE_VET_INTRO =
  'Move Trust Hub is a curated research directory. Before a mover appears in the directory, we apply the checks below using public FMCSA data and editorial filters.';
