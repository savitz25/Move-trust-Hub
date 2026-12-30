import { NextResponse } from 'next/server';
import { getCompanyBySlugAsync } from '@/lib/data-server';
import { isApiComparePublishable } from '@/lib/provider/api-publication';
import { omitUnrecordedPublicComplaints } from '@/lib/provider/public-complaints';
import { isIdentityHeldCompany } from '@/lib/verification/identity-hold';
import { isPubliclyDisplayableCompany } from '@/lib/trust/company-display-policy';
import { finalizeCompanyEnrichmentForDisplay } from '@/lib/verification/company-display-enrichment';
import { stripPublicReputationScore } from '@/lib/directory/public-company-payload';
import type { Company } from '@/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX = 8;

/**
 * Live company hydration for /compare — same source of truth as profiles
 * (getCompanyBySlugAsync / DB + unified catalog).
 *
 * GET /api/compare/companies?slugs=a,b,c
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const raw = searchParams.get('slugs') || searchParams.get('add') || '';
  const slugs = [
    ...new Set(
      raw
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, MAX)
    ),
  ];

  if (slugs.length === 0) {
    return NextResponse.json({ companies: [] as Company[] });
  }

  const results = await Promise.all(
    slugs.map(async (slug) => {
      try {
        const company = await getCompanyBySlugAsync(slug);
        // publicationState is read here. The public payload strip drops it.
        if (
          !company ||
          !isApiComparePublishable(company) ||
          isIdentityHeldCompany(company) ||
          !isPubliclyDisplayableCompany(company)
        ) {
          return null;
        }
        const finalized = finalizeCompanyEnrichmentForDisplay(company);
        // Strip huge county arrays from compare payload (profile has full row)
        const { coverageCounties: _c, ...rest } = finalized;
        return omitUnrecordedPublicComplaints(stripPublicReputationScore(rest)) as Company;
      } catch (e) {
        console.error('[api/compare/companies]', slug, e);
        return null;
      }
    })
  );

  const companies = results.filter(Boolean);

  return NextResponse.json(
    { companies },
    {
      headers: {
        'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
      },
    }
  );
}
