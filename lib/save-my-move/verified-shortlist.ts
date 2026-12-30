import { createClient } from '@/lib/supabase/server';
import { getCompanyBySlugAsync } from '@/lib/data-server';
import { isContainedPublicCompany } from '@/lib/verification/identity-hold';
import { type ShortlistMoverCard } from '@/lib/my-move-plan/shortlist-mover-card';
import { SITE_URL } from '@/lib/seo/site-metadata';
import type { Company } from '@/types';
import { extractContactFromFmcsaRaw } from '@/lib/fmcsa/company-from-row';
import { resolveRegulatoryEvidenceFromCompany } from '@/lib/fmcsa/regulatory-evidence';

export type ShortlistLoadDeps = {
  loadCompany?: (slug: string) => Promise<Company | null | undefined>;
  loadPhones?: (slugs: string[]) => Promise<Map<string, string>>;
};

function authorityLabel(company: Company): string | null {
  const evidence = resolveRegulatoryEvidenceFromCompany(company);
  if (company.outOfService) return 'Out of service';
  if (evidence.authorityStatusText && evidence.authorityStatusText !== 'Authority status unknown') {
    return evidence.authorityStatusText;
  }
  if (evidence.authorityActive === true) return 'Active authority';
  if (evidence.authorityActive === false) return 'Inactive authority';
  if (company.usdotStatus) return company.usdotStatus;
  return null;
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim();
  return t.length > 0 ? t : null;
}

function telephoneFromFmcsaRaw(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const carrier = raw as Record<string, unknown>;
  return nonEmptyString(carrier.telephone) || nonEmptyString(carrier.phone);
}

function companyToShortlistCard(
  company: Company,
  fmcsaExtras?: { phone?: string | null }
): ShortlistMoverCard {
  // Stored columns and Google snapshots have no provenance on this card.
  const heldContact = extractContactFromFmcsaRaw(company.fmcsaRaw);
  const phone = nonEmptyString(fmcsaExtras?.phone) || heldContact.phone || null;
  const address = heldContact.physicalAddress;
  const website = null;
  const email = null;

  const evidence = resolveRegulatoryEvidenceFromCompany(company);
  return {
    name: company.name,
    slug: company.slug,
    profileUrl: `${SITE_URL}/companies/${company.slug}`,
    overallRating: null,
    reviewCount: null,
    reputationScore: null,
    googleRating: null,
    googleReviewCount: null,
    fmcsaSafetyRating: evidence.safetyRating || company.fmcsaSafetyRating || null,
    entityType: evidence.entityType ?? company.entityType ?? null,
    usdotNumber: evidence.usdot || company.usdotNumber || null,
    mcNumber: evidence.mcFormatted || evidence.mcDigits || company.mcNumber || null,
    powerUnits: evidence.powerUnits ?? company.powerUnits ?? null,
    authorityLabel: authorityLabel(company),
    address,
    phone,
    email,
    website,
  };
}

/** Batch-load FMCSA telephone from fmcsa_raw for shortlisted slugs. */
async function loadFmcsaPhoneBySlug(slugs: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!slugs.length) return map;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('companies')
      .select('slug, fmcsa_raw')
      .in('slug', slugs);
    if (error || !data) return map;
    for (const row of data) {
      const slug = typeof row.slug === 'string' ? row.slug : '';
      const phone = telephoneFromFmcsaRaw(row.fmcsa_raw);
      if (slug && phone) map.set(slug, phone);
    }
  } catch {
    // best-effort enrichment
  }
  return map;
}

/** Names on the email come only from movers that resolved to a public company. */
export function verifiedShortlistNames(cards: ShortlistMoverCard[]): string[] {
  return cards.map((card) => card.name.trim()).filter((name) => name.length > 0);
}

export async function resolveShortlistMovers(
  slugs: string[],
  deps?: ShortlistLoadDeps
): Promise<ShortlistMoverCard[]> {
  const unique = [...new Set(slugs.map((s) => s.trim()).filter(Boolean))].slice(0, 3);
  if (!unique.length) return [];

  const loadCompany = deps?.loadCompany ?? getCompanyBySlugAsync;
  const loadPhones = deps?.loadPhones ?? loadFmcsaPhoneBySlug;
  const fmcsaPhones = await loadPhones(unique);
  const cards: ShortlistMoverCard[] = [];
  for (const slug of unique) {
    try {
      const company = await loadCompany(slug);
      if (!company || !isContainedPublicCompany(company)) continue;
      cards.push(
        companyToShortlistCard(company, {
          phone: fmcsaPhones.get(slug) ?? null,
        })
      );
    } catch {
      // A failed load is omitted. Caller-supplied names are not a substitute.
    }
  }
  return cards;
}
