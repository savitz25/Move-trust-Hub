// Core domain types for Move Trust Hub

export type ServiceType = 
  | 'Full Service'
  | 'Carrier'
  | 'Broker'
  | 'Carrier / Broker'
  | 'Local Mover'
  | 'Container / Portable'
  | 'Auto Transport'
  | 'Storage';

export type Region = 
  | 'All 50 States'
  | 'Continental US'
  | 'East Coast'
  | 'West Coast'
  | 'Midwest'
  | 'South'
  | 'Northeast'
  | 'Southeast'
  | 'Southwest'
  | 'Pacific Northwest';

/** Intelligent coverage filter for /companies directory */
export type CoverageFilterMode = 'any' | 'national' | 'regional' | 'state';

export type DirectoryCoverageFilter = {
  mode: CoverageFilterMode;
  /** When mode = regional */
  region?: Region | null;
  /** 2-letter state code when mode = state */
  stateCode?: string | null;
  /** County slugs within stateCode (empty = whole state) */
  countySlugs?: string[];
};

export interface Company {
  /**
   * A bundled catalog listing (data/active-directory-movers.ts or a county catalog) that no
   * live company record matched. It carries no regulatory evidence: no USDOT or MC, role,
   * coverage or authority. See withholdUnmatchedListing in lib/directory/active-directory-snapshot.ts.
   */
  catalogListingOnly?: boolean;
  identifierIntegrity?: import("@/lib/fmcsa/association-integrity").AssociationIntegrity;
  id: string;
  slug: string;
  name: string;
  logo?: string;
  shortDescription: string;
  description: string;
  foundedYear: number;
  headquarters: string;
  website: string;
  /** FMCSA physical street address when captured */
  physicalAddress?: string | null;
  /** Business phone from FMCSA / Google / website scrape */
  phone?: string | null;
  /** Business contact email (website scrape or onboarding) */
  email?: string | null;
  /**
   * interstate = USDOT movers for main /companies directory.
   * intrastate = local/in-state only (county pages).
   */
  serviceScope?: 'interstate' | 'intrastate' | null;
  /** Local coverage counties (intrastate). */
  coverageCounties?: Array<{ stateSlug: string; countySlug: string; name?: string }> | null;

  // Licensing & Compliance (FMCSA)
  usdotNumber: string;
  mcNumber: string;
  /**
   * FMCSA legal entity name (when different from public `name` / DBA).
   * Shown in Licensing & Compliance; directory cards use `name` (DBA-preferred).
   */
  fmcsaLegalName?: string | null;
  /** FMCSA DBA from matched census / reviewed snapshot when distinct. */
  dbaName?: string | null;
  /**
   * Matched FMCSA census payload. Used by the regulatory-evidence resolver.
   * Directory client DTOs omit this blob.
   */
  fmcsaRaw?: Record<string, unknown> | null;
  /**
   * Server-resolved interstate HHG authority for public DTOs after `fmcsaRaw` is stripped.
   * Not a database column.
   */
  interstateHhgAuthority?:
    | 'current'
    | 'not_current'
    | 'unknown'
    | 'broker_record'
    | 'intrastate'
    | 'inactive';
  /**
   * Server-resolved role badges for public DTOs after `fmcsaRaw` is stripped.
   * Not a database column.
   */
  publicTypeBadges?: Array<{
    id: string;
    label: string;
    description: string;
    variant: 'local' | 'carrier' | 'broker' | 'mixed';
  }>;
  /**
   * Complaints-API fact for directory and shortlist payloads.
   * Count, source, retrieval time, and failed-check status. Not fmcsa_raw.
   */
  complaintEvidence?: import('@/lib/fmcsa/complaint-evidence').DirectoryComplaintEvidence | null;
  fmcsaSafetyRating: 'Satisfactory' | 'Conditional' | 'Unsatisfactory' | 'Not Rated';
  fmcsaComplaints: number; // last 2 years reported. 0 is a stored zero, not a missing count.
  /** False when the complaints column is null. Missing is not zero. */
  fmcsaComplaintsRecorded?: boolean;
  /** Null when unknown. No FMCSA source reports it, so it is never a rate denominator. */
  fmcsaShipments: number | null;
  /** FMCSA automated refresh fields */
  fmcsaLastChecked?: string | null;
  authorityActive?: boolean | null;
  /** True: an order is on file. False: an FMCSA check found none. Null: never checked. */
  outOfService?: boolean | null;
  complaintsLast12m?: number;
  revocationDate?: string | null;
  fmcsaDataHash?: string | null;
  /** FMCSA census entity type (Broker, Carrier, Carrier/Broker, etc.) */
  entityType?: string | null;
  /** FMCSA operating status derived from fmcsa_raw */
  usdotStatus?: 'ACTIVE' | 'OUT OF SERVICE' | 'INACTIVE' | null;
  /** Fleet size from FMCSA census */
  powerUnits?: number | null;
  /**
   * FMCSA cargo-carried list names Household Goods. true = listed, false = a
   * cargo list was captured without it, null/undefined = no cargo list captured.
   */
  householdGoodsCargoListed?: boolean | null;
  /**
   * fmcsa_raw._safer_hhg_audit.category (Dec 23 2026 SAFER HHG audit).
   * 'unverified' = the audit on file names a different USDOT than this company.
   * null/undefined = no audit on file.
   */
  saferHhgAuditCategory?: string | null;
  /** fmcsa_raw._safer_hhg_audit.usdot_status is OUT-OF-SERVICE. */
  saferHhgAuditOutOfService?: boolean;
  /** When the SAFER HHG audit looked this USDOT up (its own retrieval time). */
  saferHhgAuditLookedUpAt?: string | null;
  /** SAFER USDOT status the audit recorded. Server-side; not in the public payload. */
  saferHhgAuditUsdotStatus?: string | null;
  /** false when the stored record had no coverage value and `coverage` is a display default. */
  coverageListed?: boolean;
  bbbRating: 'A+' | 'A' | 'A-' | 'B+' | 'B' | 'B-' | 'C+' | 'C' | 'C-' | 'D+' | 'D' | 'D-' | 'F' | 'NR';
  bbbAccredited: boolean;
  /** BBB automated refresh fields */
  bbbLastChecked?: string | null;
  complaintsLast36m?: number;
  bbbCustomerReviews?: number;
  bbbDataHash?: string | null;
  bbbBusinessId?: string | null;
  bbbAlertCount?: number;

  // Reputation
  overallRating: number; // 0-5
  /** Null when the database has no review count. An explicit zero stays zero. */
  reviewCount: number | null;
  /**
   * Stored editorial composite. Consumer surfaces must not display or sort by it.
   * Public payloads set this to 0.
   */
  reputationScore: number;
  /** Selected display rating. Does not change directory sort or eligibility. */
  ratingProvenance?: import('@/lib/verification/rating-provenance').RatingProvenance;
  /**
   * Profile co-holder read for one place id. Listing SQL does not populate
   * this, and it is not a place reservation.
   */
  placeAssociationContext?: {
    holders: import('@/lib/verification/rating-provenance').PlaceHolder[];
    enumeration: import('@/lib/verification/rating-provenance').HolderEnumeration;
    /**
     * Application fetch time copied from Google last_fetched.
     * Not a co-holder check and not a stored evidence-version column.
     */
    googleFetchedAt?: string | null;
  };

  // Business
  yearsInBusiness: number;
  avgPricePerMove: number; // estimated average $ for 3BR cross-country
  priceRange: string; // e.g. "$$$ - Premium"

  // Coverage & Specialties
  coverage: Region;
  services: ServiceType[];
  specialties: string[]; // e.g. "Military", "Senior", "Art & Antiques", "International"

  // Aggregated review breakdown
  ratingBreakdown: {
    fiveStar: number;
    fourStar: number;
    threeStar: number;
    twoStar: number;
    oneStar: number;
  };

  // Trust signals
  isVerified: boolean; // we mark as verified if we have direct data sources
  lastUpdated: string; // ISO date
  /** Fail-closed publication lifecycle. Absent on seed rows. */
  publicationState?: import('@/lib/provider/types').PublicationState | null;
  /** Sitemap eligibility. undefined means legacy/unmigrated (treat as indexable). */
  indexable?: boolean | null;
  /** Capability evidence for authority-verified badges. Defaults to INFERRED. */
  capabilityEvidenceState?: import('@/lib/provider/types').CapabilityEvidenceState | null;

  /** Google Places API enrichment */
  googleData?: import('@/lib/verification/types').GooglePlacesData | null;
  /** Public scrape enrichment (BBB / Trustpilot / Yelp) — lower confidence */
  publicScrapeData?: import('@/lib/verification/types').PublicScrapeData | null;
}

export interface Review {
  id: string;
  companyId: string;
  companyName?: string;
  author: string;
  rating: number;
  date: string; // ISO
  source: 'Google' | 'BBB' | 'Trustpilot' | 'Yelp' | 'MoverReviews' | 'Verified Customer';
  title?: string;
  content: string;
  verified: boolean; // true for verified move
  location?: string;
}

export type SortOption = 
  | 'relevance'
  | 'name'
  /** Legacy URL value. Public order treats this as name A–Z. */
  | 'reputation'
  | 'rating'
  | 'reviews'
  | 'price-low'
  | 'price-high'
  | 'years'
  | 'complaints';

export interface DirectoryFilters {
  search: string;
  sort: SortOption;
  minRating: number;
  maxPrice: number;
  services: ServiceType[];
  /** @deprecated Prefer coverageFilter — kept for URL/API backward compatibility */
  coverage: Region | 'Any' | 'National' | 'Regional';
  /** Structured coverage: National / Regional / State / County */
  coverageFilter?: DirectoryCoverageFilter;
  bbbMin?: string;
  onlyFullService: boolean;
  onlyVerified: boolean;
  specialties: string[];
}

export interface ComparisonCompany extends Company {
  selected: boolean;
}

// Admin types (simple)
export interface AdminCompanyInput extends Omit<Company, 'id' | 'reputationScore' | 'yearsInBusiness' | 'ratingBreakdown'> {
  id?: string;
}
