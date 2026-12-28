/** Generic header pill (finance subpaths). */
export const HEADER_TRUST_BADGE = 'INDEPENDENT DIRECTORY';

/** Move hub header — makes moving authority obvious in chrome. */
export const MOVE_HEADER_TRUST_BADGE = 'INDEPENDENT FMCSA MOVER DIRECTORY';

/** Insurance specialist header pill. */
export const INSURANCE_HEADER_TRUST_BADGE =
  'INDEPENDENT DIRECTORY · DOI RECORDS CHECKED · NO PAID PLACEMENTS';

/** Hero eyebrow — same core message with transparency qualifiers. */
export const HERO_TRUST_EYEBROW =
  'INDEPENDENT FMCSA MOVER DIRECTORY · NO LEAD FEES · NO PAID PLACEMENTS';

/** Insurance homepage hero eyebrow. */
export const INSURANCE_HERO_TRUST_EYEBROW =
  'INDEPENDENT DIRECTORY · DOI RECORDS CHECKED · NO PAID PLACEMENTS · LISTING ORDER IS NOT FOR SALE';

export const CTA_BROWSE_VERIFIED_MOVERS = 'Browse the mover directory';
export const CTA_COMPARE_MOVERS = 'Compare Movers';
export const CTA_COMPARE_TRUSTED_MOVERS = 'Compare Movers';

export const DIRECTORY_INDEPENDENCE_TAGLINE =
  'Independent directory — not affiliated with listed movers. We do not sell leads or match you with carriers.';

// Note: do not re-export from site-stats here — that module is server-only.
// Import methodology helpers from '@/lib/trust/site-stats' in Server Components.

/** Company type badges shown next to the profile name. */
export const TYPE_BADGE_LEGEND = [
  {
    id: 'local-mover',
    label: 'Local Mover',
    description:
      'In-state only movers. They hold a USDOT number for legitimacy but do not have interstate operating authority. They serve specific counties within one state.',
  },
  {
    id: 'carrier',
    label: 'Carrier',
    description:
      'FMCSA-licensed interstate mover authorized to transport household goods across state lines.',
  },
  {
    id: 'broker',
    label: 'Broker',
    description:
      'Arranges moves but does not perform the transportation. Works with licensed carriers.',
  },
  {
    id: 'carrier-broker',
    label: 'Carrier/Broker',
    description: 'Holds both carrier and broker authority.',
  },
  {
    id: 'auto-carrier',
    label: 'Auto Carrier',
    description: 'Auto-transport carrier that physically hauls vehicles.',
  },
  {
    id: 'auto-broker',
    label: 'Auto Broker',
    description: 'Arranges vehicle shipping; does not itself haul the vehicle unless a separate carrier authority is on file.',
  },
] as const;

export const VERIFICATION_BADGE_LEGEND = [
  {
    id: 'directory',
    label: 'In directory · FMCSA record checked',
    description:
      'Listed after checks of public FMCSA data (USDOT/MC). Not a paid placement or endorsement. FMCSA licenses movers for interstate (state-to-state) moves under the U.S. Department of Transportation.',
  },
  {
    id: 'fmcsa',
    label: 'FMCSA record checked',
    description:
      'Licensed by the U.S. Department of Transportation for interstate (state-to-state) moves. We confirmed active operating authority and a satisfactory FMCSA safety rating on our most recent public SAFER check.',
  },
  {
    id: 'fmcsa-warning',
    label: 'FMCSA Warning',
    description:
      'Conditional or unsatisfactory FMCSA safety rating — review the official SAFER record before booking. FMCSA is the federal agency that licenses interstate movers.',
  },
  {
    id: 'fmcsa-critical',
    label: 'Authority Alert',
    description:
      'Out-of-service or inactive authority flagged on the latest FMCSA check. Do not treat this carrier as fully cleared for interstate moves until you re-verify on SAFER.',
  },
  {
    id: 'bbb-verified',
    label: 'BBB listing checked',
    description:
      'Confirmed BBB business listing from our most recent public scrape or BBB API check — includes rating when available. When no BBB listing is confirmed, no BBB badge is shown.',
  },
  {
    id: 'google',
    label: 'Google Rating',
    description: 'Public Google Business rating snapshot — confirm independently on Google Maps.',
  },
] as const;
