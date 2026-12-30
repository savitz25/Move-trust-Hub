/** Single source of truth for the mover evidence explainer (E-E-A-T). */

export const REPUTATION_SCORE_FACTORS = [
  {
    id: 'reviews',
    label: 'Review volume & recency',
    detail:
      'Named, attributable reviews with enough volume to be meaningful. We prioritize recent feedback from the last 24 months. Shown as an attributed snapshot, never converted into a TrustHub point value.',
  },
  {
    id: 'fmcsa',
    label: 'FMCSA safety & complaints',
    detail:
      'USDOT authority status, safety rating, and the FMCSA complaint count when a real count exists. Presented as separate source evidence — not a pass/fail grade.',
  },
  {
    id: 'longevity',
    label: 'Years in business',
    detail:
      'Operating history for interstate household goods moves, when on file.',
  },
] as const;

export const REPUTATION_SCORE_SUMMARY =
  'We do not calculate a TrustHub score, grade, or "safer choice" ranking for movers. What you see here is the underlying evidence itself — FMCSA authority and safety records, moderated community reviews, and business tenure — each labeled with its source. Third-party review text is not republished. We never fabricate reviews or inflate ratings.';
