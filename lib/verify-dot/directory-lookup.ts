import 'server-only';

import { resolveCompanyFromList } from '@/lib/directory/slug-resolution';
import { seedCompanies } from '@/data/seed-companies';
import { seedDataEnabled } from '@/lib/companies/seed-data-mode';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { getCompanyByCarrierFromDb } from '@/lib/supabase/queries/companies';
import { normalizeMc, normalizeUsdot } from '@/lib/trust/license-verification';
import type { FmcsaPreview } from '@/lib/verify-dot/fmcsa';
import type { ParsedCarrierNumber } from '@/lib/verify-dot/schema';
import type { Company } from '@/types';
import { resolveRegulatoryEvidenceFromCompany } from '@/lib/fmcsa/regulatory-evidence';
import { quoteCheckRoleFromCompany, type QuoteCheckDirectoryRole } from '@/lib/move-quote-check/directory-role';
import { isContainedPublicCompany } from '@/lib/verification/identity-hold';

function censusText(raw: Record<string, unknown> | null | undefined, keys: string[]): string | undefined {
  if (!raw) return undefined;
  for (const key of keys) {
    const value = raw[key];
    if (value == null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return undefined;
}

function companyToPreview(company: Company): FmcsaPreview {
  const evidence = resolveRegulatoryEvidenceFromCompany(company);
  const raw = company.fmcsaRaw ?? null;
  const inactive = evidence.interstateHhgAuthority === 'inactive';
  const allowedToOperate = censusText(raw, ['allowedToOperate', 'allowToOperate']);
  return {
    legalName: evidence.legalName || company.name,
    dbaName: evidence.dbaName ?? undefined,
    identifierIntegrity: company.identifierIntegrity,
    physicalAddress: company.headquarters || undefined,
    safetyRating: evidence.safetyRating,
    allowedToOperate: company.identifierIntegrity ? undefined : allowedToOperate,
    usdotStatus: inactive ? 'INACTIVE' : company.usdotStatus ?? undefined,
    usdot: evidence.usdot || normalizeUsdot(company.usdotNumber) || undefined,
    mcNumber: evidence.mcDigits ? normalizeMc(evidence.mcDigits) || undefined : undefined,
    entityType: evidence.entityType ?? undefined,
    authorityStatus: evidence.operatingAuthorityText ?? evidence.authorityStatusText,
    storedAuthorityAsOf: company.fmcsaLastChecked ?? undefined,
    powerUnits: evidence.powerUnits ?? undefined,
    outOfService: company.outOfService ? 'Yes' : undefined,
    source: 'directory',
  };
}

function companyFromListMatch(
  companies: Company[],
  parsed: ParsedCarrierNumber
): Company | undefined {
  const keys =
    parsed.type === 'DOT'
      ? [parsed.value, `dot-${parsed.value}`]
      : [parsed.value, `mc-${parsed.value}`];

  for (const key of keys) {
    const fromList = resolveCompanyFromList(companies, key);
    if (fromList) return fromList;
  }

  return companies.find((company) => {
    if (parsed.type === 'DOT') {
      return normalizeUsdot(company.usdotNumber) === parsed.value;
    }
    return normalizeMc(company.mcNumber) === parsed.value;
  });
}

/**
 * Find an existing directory profile for a USDOT/MC query.
 * DB-first (profile-page resolution), then cached list fallback with normalized matching.
 */
export async function findCompanyByCarrierNumber(
  parsed: ParsedCarrierNumber,
  legalNameHint?: string
): Promise<{
  preview: FmcsaPreview | null;
  slug?: string;
  name?: string;
  directoryRole?: QuoteCheckDirectoryRole | null;
  complaintsLast12m?: number | null;
  complaintsLast36m?: number | null;
  authorityStatus?: string;
}> {
  const fromDb = await getCompanyByCarrierFromDb(parsed, legalNameHint);
  if (fromDb && !isContainedPublicCompany(fromDb)) return { preview: null };
  if (fromDb) {
    const preview = companyToPreview(fromDb);
    return {
      slug: fromDb.slug,
      name: fromDb.name,
      preview,
      directoryRole: quoteCheckRoleFromCompany(fromDb),
      complaintsLast12m: fromDb.complaintsLast12m ?? null,
      complaintsLast36m: fromDb.complaintsLast36m ?? null,
      authorityStatus: preview.authorityStatus,
    };
  }

  // Sample companies answer only in explicit seed mode, never because the database is missing.
  const fromList =
    !isSupabaseConfigured() && seedDataEnabled()
      ? companyFromListMatch(seedCompanies, parsed)
      : undefined;
  if (!fromList || !isContainedPublicCompany(fromList)) return { preview: null };

  const preview = companyToPreview(fromList);
  return {
    slug: fromList.slug,
    name: fromList.name,
    preview,
    directoryRole: quoteCheckRoleFromCompany(fromList),
    complaintsLast12m: fromList.complaintsLast12m ?? null,
    complaintsLast36m: fromList.complaintsLast36m ?? null,
    authorityStatus: preview.authorityStatus,
  };
}
