import { NextResponse } from 'next/server';
import { apiCacheControl } from '@/lib/cache/control';
import { prepareCompaniesForDirectoryClient } from '@/lib/directory/directory-client-payload';
import {
  comparePublicCompaniesByName,
  stripPublicReputationScore,
} from '@/lib/directory/public-company-payload';
import { getPerformanceFlags } from '@/lib/edge-config/get-performance-flags';
import { getAllCompanies } from '@/lib/data-server';
import { isApiComparePublishable } from '@/lib/provider/api-publication';
import { omitUnrecordedPublicComplaints } from '@/lib/provider/public-complaints';
import { isIdentityHeldCompany } from '@/lib/verification/identity-hold';
import {
  CATALOG_UNAVAILABLE_MESSAGE,
  isCompanyCatalogUnavailable,
} from '@/lib/companies/seed-data-mode';

export const revalidate = 3600;

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

function parseNonNegInt(raw: string | null, fallback: number): number {
  if (raw == null || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/**
 * GET /api/companies
 * Query:
 *   limit   — page size (default 50, max 200)
 *   offset  — skip N (default 0)
 *   fields  — "full" | "directory" (lean client payload)
 *
 * Unbounded full dump removed to reduce scrape/DoS payload (~500KB+).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const limit = clamp(parseNonNegInt(searchParams.get('limit'), DEFAULT_LIMIT), 1, MAX_LIMIT);
  const offset = parseNonNegInt(searchParams.get('offset'), 0);
  const fields = searchParams.get('fields') === 'directory' ? 'directory' : 'full';

  let all: Awaited<ReturnType<typeof getAllCompanies>>;
  let flags: Awaited<ReturnType<typeof getPerformanceFlags>>;
  try {
    [all, flags] = await Promise.all([getAllCompanies(), getPerformanceFlags()]);
  } catch (err) {
    if (!isCompanyCatalogUnavailable(err)) throw err;
    // No sample companies stand in for the live list, and the failure is not cached.
    return NextResponse.json(
      { error: 'catalog_unavailable', message: CATALOG_UNAVAILABLE_MESSAGE },
      { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } }
    );
  }

  // stripPublicReputationScore drops publicationState, so the publishable
  // check and the identity hold run on the server rows before paging.
  const publishable = all.filter(
    (company) => isApiComparePublishable(company) && !isIdentityHeldCompany(company)
  );
  const ordered = [...publishable].sort(comparePublicCompaniesByName);
  const page = ordered.slice(offset, offset + limit);
  const prepared = fields === 'directory' ? prepareCompaniesForDirectoryClient(page) : page;
  const companies = prepared.map((company) =>
    omitUnrecordedPublicComplaints(stripPublicReputationScore(company))
  );

  return NextResponse.json(
    {
      companies,
      count: companies.length,
      total: publishable.length,
      limit,
      offset,
      fields,
      hasMore: offset + companies.length < publishable.length,
    },
    {
      headers: {
        'Cache-Control': apiCacheControl(flags.apiCacheSeconds),
      },
    }
  );
}
