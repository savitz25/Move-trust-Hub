import { seedCompanies } from '@/data/seed-companies';
import type { RatingProvenance } from '@/lib/verification/rating-provenance';
import type { Company } from '@/types';

/**
 * Hand-written values in data/seed-companies.ts have no named source or date.
 * When a live row still carries that exact copy, drop it from shopper display.
 * Coverage, headquarters, USDOT, and authority stay — those are not this copy.
 */

function dotKey(value: string | null | undefined): string {
  return String(value ?? '').replace(/\D/g, '').replace(/^0+/, '');
}

let bySlug: Map<string, Company> | null = null;
let byDot: Map<string, Company> | null = null;

function seedIndexes(): { bySlug: Map<string, Company>; byDot: Map<string, Company> } {
  if (!bySlug || !byDot) {
    bySlug = new Map();
    byDot = new Map();
    for (const row of seedCompanies) {
      const slug = (row.slug || '').trim().toLowerCase();
      if (slug) bySlug.set(slug, row);
      const dot = dotKey(row.usdotNumber);
      if (dot) byDot.set(dot, row);
    }
  }
  return { bySlug, byDot };
}

function seedFor(company: Pick<Company, 'slug' | 'usdotNumber'>): Company | undefined {
  const { bySlug: slugs, byDot: dots } = seedIndexes();
  const slug = (company.slug || '').trim().toLowerCase();
  if (slug && slugs.has(slug)) return slugs.get(slug);
  const dot = dotKey(company.usdotNumber);
  if (dot && dots.has(dot)) return dots.get(dot);
  return undefined;
}

function sameText(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = (left || '').trim();
  const b = (right || '').trim();
  return Boolean(a) && a === b;
}

function sameList(left: readonly string[] | null | undefined, right: readonly string[] | null | undefined): boolean {
  const a = [...(left ?? [])].map((item) => item.trim()).filter(Boolean).sort();
  const b = [...(right ?? [])].map((item) => item.trim()).filter(Boolean).sort();
  return a.length > 0 && a.length === b.length && a.every((item, index) => item === b[index]);
}

export function omitUnsourcedSeedFields<T extends Company>(company: T): T {
  const seed = seedFor(company);
  if (!seed) return company;
  const next: T = { ...company };
  if (sameText(next.description, seed.description)) next.description = '';
  if (sameText(next.shortDescription, seed.shortDescription)) next.shortDescription = '';
  if (next.avgPricePerMove && next.avgPricePerMove === seed.avgPricePerMove) next.avgPricePerMove = 0;
  if (sameText(next.priceRange, seed.priceRange)) next.priceRange = '';
  if (next.yearsInBusiness && next.yearsInBusiness === seed.yearsInBusiness) next.yearsInBusiness = 0;
  if (next.foundedYear && next.foundedYear === seed.foundedYear) next.foundedYear = 0;
  if (sameList(next.specialties, seed.specialties)) next.specialties = [];
  if (next.fmcsaComplaintsRecorded !== true && next.fmcsaComplaints === seed.fmcsaComplaints) {
    next.fmcsaComplaints = 0;
  }
  if (next.fmcsaShipments && next.fmcsaShipments === seed.fmcsaShipments) {
    next.fmcsaShipments = null;
  }
  const sourced = Boolean(
    next.ratingProvenance?.sourceLabel && next.ratingProvenance?.observedAt
  );
  if (
    !sourced &&
    next.overallRating === seed.overallRating &&
    next.reviewCount === seed.reviewCount
  ) {
    const seedRating = Number(seed.overallRating);
    const seedCount = Number(seed.reviewCount);
    const removingPositive =
      (Number.isFinite(seedRating) && seedRating > 0) ||
      (Number.isFinite(seedCount) && seedCount > 0);
    next.overallRating = 0;
    next.reviewCount = 0;
    next.reputationScore = 0;
    if (removingPositive) {
      next.ratingProvenance = withheldUnsourcedSeedRating(next);
    }
  }
  return next;
}

/** Marks a removed catalog rating so a later zero is not read as "no reviews". */
function withheldUnsourcedSeedRating(company: Pick<Company, 'id' | 'slug'>): RatingProvenance {
  return {
    providerId: company.id || company.slug || '',
    source: 'none',
    sourceLabel: '',
    scope: 'none',
    scopeLabel: '',
    observedAt: null,
    rating: null,
    reviewCount: null,
    placeId: null,
    placeName: null,
    applicable: false,
    withheldReason: 'unsourced_seed',
  };
}
