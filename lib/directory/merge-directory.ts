import { isDistinctUsableDba } from '@/lib/companies/public-display-name';
import { normalizedBusinessName } from '@/lib/fmcsa/reviewed-safer-snapshots';
import { normalizeCompanyForDisplay } from '@/lib/directory/normalize-company';
import {
  isDisplayableGoogleForUi,
  sanitizeGooglePlacesForDisplay,
} from '@/lib/verification/display-enrichment';
import {
  applyRatingProvenance,
  nameIdentityScore,
  hasSharedLocationEvidence,
  isVerifiedGoogleEvidence,
} from '@/lib/verification/rating-provenance';
import { hasPlaceIdOnly } from '@/lib/verification/stored-third-party-fields';
import { GOOGLE_PLACES_MIN_ACCEPT_SCORE } from '@/lib/verification/google-places-name-queries';
import { displayUsdotNumber } from '@/lib/trust/license-verification';
import type { GooglePlacesData } from '@/lib/verification/types';
import type { Company } from '@/types';

function profileRichnessScore(company: Company): number {
  return (
    (company.services?.length ?? 0) * 10 +
    (company.description?.length ?? 0) +
    (company.shortDescription?.length ?? 0)
  );
}

/**
 * Public display name for merged rows.
 * Never let a richer catalog snapshot overwrite a DB-resolved DBA with the legal name.
 */
function pickPublicDisplayName(directory: Company, catalog: Company): string {
  const legal =
    directory.fmcsaLegalName?.trim() || catalog.fmcsaLegalName?.trim() || null;
  const dirName = directory.name?.trim() || '';
  const catName = catalog.name?.trim() || '';

  // Prefer a distinct DBA from either side when we know the legal entity name.
  if (dirName && isDistinctUsableDba(dirName, legal)) return dirName;
  if (catName && isDistinctUsableDba(catName, legal)) return catName;

  // Default: DB mapRow name (already DBA-resolved) over static catalog legal name.
  return dirName || catName || 'Unnamed company';
}

/** Overlay Google/scrape enrichment from a sparse DB stub onto the richer catalog profile. */
export function mergeEnrichmentOntoProfile(base: Company, enrichment: Company): Company {
  // Prefer any usable Google snapshot from either side (DB often has it; catalog rarely).
  const baseG = sanitizeGooglePlacesForDisplay(base.googleData);
  const enrichG = sanitizeGooglePlacesForDisplay(enrichment.googleData);
  const provider = {
    id: enrichment.id || base.id,
    name: enrichment.name || base.name,
    legalName: enrichment.fmcsaLegalName || base.fmcsaLegalName,
    usdotNumber: enrichment.usdotNumber || base.usdotNumber,
    website: enrichment.website || base.website,
    phone: enrichment.phone || base.phone,
    headquarters: enrichment.headquarters || base.headquarters,
  };
  const applicableGoogle = (candidate: GooglePlacesData | null) => {
    if (!candidate?.name?.trim()) return false;
    return (
      hasSharedLocationEvidence(candidate) ||
      nameIdentityScore(candidate.name, candidate.formatted_address, provider) >=
        GOOGLE_PLACES_MIN_ACCEPT_SCORE
    );
  };
  const namelessLegacy = (candidate: GooglePlacesData | null) =>
    Boolean(
      candidate &&
        !candidate.name?.trim() &&
        (candidate.rating ?? 0) > 0 &&
        (candidate.review_count ?? 0) > 0
    );
  const google =
    (applicableGoogle(enrichG) ? enrichG : null) ??
    (applicableGoogle(baseG) ? baseG : null) ??
    (namelessLegacy(enrichG) ? enrichG : null) ??
    (namelessLegacy(baseG) ? baseG : null) ??
    (!applicableGoogle(enrichG) && enrichG?.name?.trim() ? enrichG : null) ??
    (!applicableGoogle(baseG) && baseG?.name?.trim() ? baseG : null);

  const googleAddr =
    isDisplayableGoogleForUi(google) && google?.formatted_address?.trim()
      ? google.formatted_address.trim()
      : null;
  const baseAddr = base.physicalAddress?.trim() || '';
  const enrichAddr = enrichment.physicalAddress?.trim() || '';
  // Prefer a fuller street address over thin "City, ST" headquarters-only seeds.
  const physicalAddress =
    (baseAddr.length > 12 && /\d/.test(baseAddr) ? baseAddr : null) ||
    (enrichAddr.length > 12 && /\d/.test(enrichAddr) ? enrichAddr : null) ||
    googleAddr ||
    baseAddr ||
    enrichAddr ||
    base.physicalAddress ||
    enrichment.physicalAddress;

  const mergedWithoutRating = normalizeCompanyForDisplay({
    ...base,
    // Live directory/DB identity must win over static catalog/seed stubs.
    id: enrichment.id || base.id,
    slug: (enrichment.slug || base.slug || '').trim() || base.slug,
    usdotNumber: enrichment.usdotNumber || base.usdotNumber,
    mcNumber: enrichment.mcNumber || base.mcNumber,
    googleData: google,
    publicScrapeData: enrichment.publicScrapeData ?? base.publicScrapeData,
    overallRating: 0,
    reviewCount: 0,
    physicalAddress: physicalAddress || base.physicalAddress,
    phone:
      base.phone?.trim() ||
      enrichment.phone?.trim() ||
      (google?.status === 'ok' ? google.phone : null) ||
      base.phone ||
      enrichment.phone,
    // Prefer confirmed scrape-backed BBB from either side (mapRow already gates grades).
    bbbRating:
      base.bbbRating && base.bbbRating !== 'NR'
        ? base.bbbRating
        : enrichment.bbbRating && enrichment.bbbRating !== 'NR'
          ? enrichment.bbbRating
          : base.bbbRating ?? 'NR',
    bbbAccredited: Boolean(base.bbbAccredited || enrichment.bbbAccredited),
    lastUpdated: enrichment.lastUpdated || base.lastUpdated,
    publicationState: enrichment.publicationState ?? base.publicationState,
    indexable: enrichment.indexable ?? base.indexable,
    serviceScope: enrichment.serviceScope ?? base.serviceScope,
    entityType: enrichment.entityType ?? base.entityType,
    services: (enrichment.services && enrichment.services.length > 0)
      ? enrichment.services
      : base.services,
    fmcsaLastChecked: enrichment.fmcsaLastChecked ?? base.fmcsaLastChecked ?? null,
    // Authority and out-of-service come from the live row only. A profile or seed base never
    // supplies them: unknown on the live row stays unknown.
    authorityActive:
      enrichment.authorityActive === true || enrichment.authorityActive === false
        ? enrichment.authorityActive
        : null,
    outOfService: enrichment.outOfService ?? null,
    usdotStatus: enrichment.usdotStatus ?? base.usdotStatus,
    powerUnits: enrichment.powerUnits ?? base.powerUnits ?? null,
    fmcsaRaw: enrichment.fmcsaRaw ?? base.fmcsaRaw ?? null,
    fmcsaComplaints: enrichment.fmcsaComplaintsRecorded === true ? enrichment.fmcsaComplaints : 0,
    fmcsaComplaintsRecorded: enrichment.fmcsaComplaintsRecorded === true,
    fmcsaLegalName: enrichment.fmcsaLegalName ?? base.fmcsaLegalName,
    dbaName: enrichment.dbaName ?? base.dbaName ?? null,
    fmcsaSafetyRating: enrichment.fmcsaSafetyRating || base.fmcsaSafetyRating,
    complaintsLast12m: enrichment.complaintsLast12m ?? base.complaintsLast12m,
    identifierIntegrity: enrichment.identifierIntegrity ?? base.identifierIntegrity,
  });
  // Second argument is the live company. Catalog/seed ratings stay on `base`
  // and are not eligible when this business has its own row.
  const rated = applyRatingProvenance(mergedWithoutRating, {
    storedRating: enrichment.overallRating,
    storedReviewCount: enrichment.reviewCount,
    seedRating: base.overallRating,
    seedReviewCount: base.reviewCount,
    realBusiness: Boolean(enrichment.id),
    samePlaceHolders: enrichment.placeAssociationContext?.holders,
    holderEnumeration: enrichment.placeAssociationContext?.enumeration,
  });
  // mapCompanyRow already confirmed the live row's place ID. Keep it for the Maps link.
  return hasPlaceIdOnly(enrichment.googleData) && isVerifiedGoogleEvidence(enrichment.ratingProvenance)
    ? {
        ...rated,
        googleData: enrichment.googleData,
        ratingProvenance: enrichment.ratingProvenance,
      }
    : rated;
}

function pickMergedProfile(directory: Company, catalog: Company): Company {
  const directoryRicher = profileRichnessScore(directory) >= profileRichnessScore(catalog);
  const base = directoryRicher ? directory : catalog;
  // The live row's identity, contact and FMCSA fields win over the catalog snapshot.
  const merged = mergeEnrichmentOntoProfile(base, directory);

  const identity = normalizeCompanyForDisplay({
    ...merged,
    // Live DB identity always wins. Catalog snapshots may still carry Task 002-era
    // copied USDOTs or names; never let those overwrite a canonical company.
    id: directory.id || merged.id,
    slug: (directory.slug || merged.slug || '').trim() || merged.slug,
    // Identifiers come from the live row only. A live row without a USDOT does not take
    // the snapshot's: the snapshot is undated and not matched to an FMCSA record.
    usdotNumber: displayUsdotNumber(directory.usdotNumber) || directory.usdotNumber || '',
    mcNumber: directory.mcNumber || '',
    name: directory.name?.trim() || pickPublicDisplayName(directory, catalog),
    description: (directory.description || '').trim(),
    shortDescription: (directory.shortDescription || '').trim(),
    avgPricePerMove: directory.avgPricePerMove || 0,
    priceRange: directory.priceRange || '',
    yearsInBusiness: directory.yearsInBusiness || 0,
    foundedYear: directory.foundedYear || 0,
    reputationScore: directory.reputationScore || 0,
    specialties: directory.specialties ?? [],
    fmcsaLegalName:
      directory.fmcsaLegalName ?? catalog.fmcsaLegalName ?? merged.fmcsaLegalName,
    // A richer snapshot base must not supply the verified flag, a shipment count or a
    // stale headquarters in place of the live row's.
    isVerified: directory.isVerified,
    fmcsaShipments: directory.fmcsaShipments,
    headquarters: directory.headquarters || merged.headquarters,
    coverage: directory.coverage || merged.coverage,
    coverageListed: directory.coverageListed,
    // Scope, role, authority and FMCSA evidence come from the live row only. Unknown there
    // stays unknown: a catalog snapshot never fills it in.
    serviceScope: directory.serviceScope ?? null,
    entityType: directory.entityType ?? null,
    fmcsaLastChecked: directory.fmcsaLastChecked ?? null,
    authorityActive:
      directory.authorityActive === true || directory.authorityActive === false
        ? directory.authorityActive
        : null,
    powerUnits: directory.powerUnits ?? null,
    fmcsaRaw: directory.fmcsaRaw ?? null,
    fmcsaComplaints: directory.fmcsaComplaintsRecorded === true ? directory.fmcsaComplaints : 0,
    fmcsaComplaintsRecorded: directory.fmcsaComplaintsRecorded === true,
    dbaName: directory.dbaName ?? merged.dbaName ?? catalog.dbaName ?? null,
    usdotStatus: directory.usdotStatus ?? null,
    outOfService: directory.outOfService ?? null,
    // FMCSA cargo-carried and the SAFER HHG audit come only from the live row's fmcsa_raw.
    householdGoodsCargoListed: directory.householdGoodsCargoListed ?? null,
    saferHhgAuditCategory: directory.saferHhgAuditCategory ?? null,
    saferHhgAuditOutOfService:
      directory.saferHhgAuditCategory != null
        ? directory.saferHhgAuditOutOfService === true
        : undefined,
    saferHhgAuditLookedUpAt: directory.saferHhgAuditLookedUpAt ?? null,
    // The live row is a matched record, whatever the catalog side says.
    catalogListingOnly: undefined,
    publicationState:
      directory.publicationState ?? catalog.publicationState ?? merged.publicationState,
    indexable: directory.indexable ?? catalog.indexable ?? merged.indexable,
    googleData: merged.ratingProvenance
      ? merged.googleData ?? null
      : directory.googleData ?? catalog.googleData ?? merged.googleData,
  });
  if (merged.ratingProvenance?.withheldReason) {
    return identity;
  }
  const holderContext =
    directory.placeAssociationContext ??
    merged.placeAssociationContext ??
    catalog.placeAssociationContext;
  return applyRatingProvenance(identity, {
    storedRating: directory.overallRating,
    storedReviewCount: directory.reviewCount,
    seedRating: catalog.overallRating,
    seedReviewCount: catalog.reviewCount,
    realBusiness: true,
    samePlaceHolders: holderContext?.holders,
    holderEnumeration: holderContext?.enumeration,
  });
}

function usdotKey(company: Company): string {
  const dot = company.usdotNumber?.replace(/\D/g, '').replace(/^0+/, '');
  return dot && dot.length >= 5 ? dot : '';
}

function slugKey(company: Company): string {
  return (company.slug || company.id || '').trim().toLowerCase().replace(/^directory-/, '');
}

function identityNames(company: Company): string[] {
  return [company.name, company.fmcsaLegalName, company.dbaName]
    .map(normalizedBusinessName)
    .filter(Boolean);
}

/**
 * Whether two records are the same business. The same slug is; a shared USDOT is only when a
 * name matches too (listing name, FMCSA legal name or DBA). Agents and affiliates list their van
 * line's USDOT, so the number alone never joins two businesses.
 */
export function sameDirectoryBusiness(a: Company, b: Company): boolean {
  const slugA = slugKey(a);
  if (slugA && slugA === slugKey(b)) return true;
  const dot = usdotKey(a);
  if (!dot || dot !== usdotKey(b)) return false;
  const namesB = new Set(identityNames(b));
  return identityNames(a).some((name) => namesB.has(name));
}

/**
 * Merge interstate directory companies with supplemental catalog movers.
 *
 * A catalog record joins a live row only when it is the same business (sameDirectoryBusiness);
 * the live row's identity and evidence then win. A catalog record that joins no live row is an
 * unmatched listing and goes through `unmatchedCatalog`, whatever it was merged with: two
 * catalog records of one business stay one unmatched listing. Live rows are never dropped for
 * sharing a USDOT with another business.
 */
export function mergeDirectoryCompanies(
  directoryCompanies: Company[],
  catalogCompanies: Company[],
  options?: { unmatchedCatalog?: (company: Company) => Company }
): Company[] {
  const live = new BusinessIndex();
  for (const company of directoryCompanies) live.upsert(company, (_existing, next) => next);

  const unmatched = new BusinessIndex();
  for (const company of catalogCompanies) {
    if (live.mergeInto(company, (row, catalog) => pickMergedProfile(row, catalog))) continue;
    // Another catalog record of the same business: keep the first, still unmatched.
    unmatched.upsert(company, (existing) => existing);
  }

  const asListing = options?.unmatchedCatalog ?? ((company: Company) => company);
  return [...live.values(), ...unmatched.values().map(asListing)];
}

/** Rows looked up by slug and by USDOT, so a merge is not a scan per record. */
class BusinessIndex {
  private rows: Company[] = [];
  private bySlug = new Map<string, number>();
  private byDot = new Map<string, number[]>();

  private find(company: Company): number {
    const slug = slugKey(company);
    const hit = slug ? this.bySlug.get(slug) : undefined;
    if (hit !== undefined) return hit;
    const dot = usdotKey(company);
    for (const index of (dot && this.byDot.get(dot)) || []) {
      if (sameDirectoryBusiness(this.rows[index]!, company)) return index;
    }
    return -1;
  }

  private keys(index: number): void {
    const row = this.rows[index]!;
    const slug = slugKey(row);
    if (slug && !this.bySlug.has(slug)) this.bySlug.set(slug, index);
    const dot = usdotKey(row);
    if (dot) {
      const list = this.byDot.get(dot) ?? [];
      if (!list.includes(index)) list.push(index);
      this.byDot.set(dot, list);
    }
  }

  upsert(company: Company, resolve: (existing: Company, next: Company) => Company): void {
    const index = this.find(company);
    if (index < 0) {
      this.rows.push(company);
      this.keys(this.rows.length - 1);
      return;
    }
    this.rows[index] = resolve(this.rows[index]!, company);
    this.keys(index);
  }

  mergeInto(company: Company, merge: (existing: Company, next: Company) => Company): boolean {
    const index = this.find(company);
    if (index < 0) return false;
    this.rows[index] = merge(this.rows[index]!, company);
    return true;
  }

  values(): Company[] {
    return [...this.rows];
  }
}
