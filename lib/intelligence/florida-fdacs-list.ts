/**
 * Public Florida FDACS registration lists.
 * Rows are the stored provider_state_authority populations counted on the homepage.
 * A verified company_id is an identity link, not an endorsement.
 */
import 'server-only';
import { unstable_cache } from 'next/cache';
import { countCredentialCurrency, floridaDate, type CredentialCurrencyCounts } from '@/lib/credentials/credential-currency';
import { floridaRegistrationCurrency } from '@/lib/state-hhg/fl/profile-presentation';
import { createAdminClient } from '@/lib/supabase/admin';
import { isSupabaseAdminConfigured } from '@/lib/supabase/config';
import { FDACS_LIST_ROUTES, fdacsProfileHref, fdacsStatusLabel, type FdacsListKind } from './florida-fdacs-routes';

export type { FdacsListKind } from './florida-fdacs-routes';

const PAGE_SIZE = 1000;
const COMPANY_CHUNK = 100;
const REVALIDATE_SEC = 1_800;

export type FdacsListRow = {
  id: string;
  name: string;
  dba: string | null;
  identifier: string;
  status: string;
  expires: string | null;
  lastChecked: string | null;
  city: string | null;
  profileHref: string | null;
  verifiedWithoutPublicProfile: boolean;
};

export type FdacsListPayload = {
  kind: FdacsListKind;
  href: string;
  total: number;
  counts: CredentialCurrencyCounts;
  rows: FdacsListRow[];
  unavailable: boolean;
};

type AuthorityRow = {
  id: string;
  legal_name: string | null;
  dba_name: string | null;
  authority_number: string | null;
  status: string | null;
  expiration_date: string | null;
  retrieved_at: string | null;
  verification_state: string | null;
  company_id: string | null;
  state_hhg_registry_staging:
    | { city_norm: string | null }
    | Array<{ city_norm: string | null }>
    | null;
};

type CompanyLink = {
  id: string;
  slug: string | null;
  publication_state: string | null;
};

type QueryResult = {
  data: unknown[] | null;
  error: { message: string } | null;
  count: number | null;
};

type ListQuery = PromiseLike<QueryResult> & {
  select: (columns: string, options?: { count?: 'exact'; head?: boolean }) => ListQuery;
  eq: (column: string, value: string) => ListQuery;
  in: (column: string, values: string[]) => ListQuery;
  order: (column: string, options: { ascending: boolean }) => ListQuery;
  range: (from: number, to: number) => ListQuery;
};

type ListClient = {
  from: (table: string) => ListQuery;
};

const SELECT =
  'id, legal_name, dba_name, authority_number, status, expiration_date, retrieved_at, verification_state, company_id, state_hhg_registry_staging(city_norm)';

function text(value: string | null | undefined): string {
  return (value ?? '').trim();
}

function cityOf(row: AuthorityRow): string | null {
  const staging = row.state_hhg_registry_staging;
  const city = Array.isArray(staging) ? staging[0]?.city_norm : staging?.city_norm;
  const value = text(city);
  return value || null;
}

function applyKind(query: ListQuery, kind: FdacsListKind): ListQuery {
  let next = query.eq('state_code', 'FL');
  if (kind === 'florida_fdacs_mb_active_registrations') {
    next = next.eq('authority_type', 'intrastate_hhg_broker').eq('status', 'active');
  } else {
    next = next.eq('authority_type', 'intrastate_mover_registration');
    if (kind === 'florida_fdacs_im_active_registrations') next = next.eq('status', 'active');
    if (kind === 'florida_fdacs_verified_identity_links') next = next.eq('verification_state', 'VERIFIED');
  }
  return next;
}

async function exactTotal(db: ListClient, kind: FdacsListKind): Promise<number | null> {
  const { count, error } = await applyKind(
    db.from('provider_state_authority').select('id', { count: 'exact', head: true }),
    kind,
  );
  if (error || typeof count !== 'number') return null;
  return count;
}

async function fetchAuthority(db: ListClient, kind: FdacsListKind): Promise<AuthorityRow[] | null> {
  const rows: AuthorityRow[] = [];
  for (let from = 0; from < 20_000; from += PAGE_SIZE) {
    const query = applyKind(db.from('provider_state_authority').select(SELECT), kind)
      .order('authority_number', { ascending: true })
      .order('id', { ascending: true });
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1);
    if (error || !data) return null;
    rows.push(...(data as AuthorityRow[]));
    if (data.length < PAGE_SIZE) return rows;
  }
  return null;
}

async function fetchCompanies(db: ListClient, ids: string[]): Promise<Map<string, CompanyLink> | null> {
  const links = new Map<string, CompanyLink>();
  for (let index = 0; index < ids.length; index += COMPANY_CHUNK) {
    const chunk = ids.slice(index, index + COMPANY_CHUNK);
    const { data, error } = await db
      .from('companies')
      .select('id, slug, publication_state')
      .in('id', chunk);
    if (error || !data) return null;
    for (const row of data as CompanyLink[]) links.set(row.id, row);
  }
  return links;
}

function toPublicRow(row: AuthorityRow, companies: Map<string, CompanyLink>, now: Date): FdacsListRow {
  const identifier = text(row.authority_number) || 'Not recorded';
  const name = text(row.legal_name) || identifier;
  const dba = text(row.dba_name) || null;
  const verified = row.verification_state === 'VERIFIED' && Boolean(text(row.company_id));
  const company = verified ? companies.get(text(row.company_id)) : undefined;
  const profileHref = verified
    ? fdacsProfileHref(
        company
          ? { slug: company.slug, publicationState: company.publication_state }
          : null,
      )
    : null;
  return {
    id: row.id,
    name,
    dba,
    identifier,
    status: fdacsStatusLabel(
      { status: row.status, expirationDate: row.expiration_date, retrievedAt: row.retrieved_at },
      now,
    ),
    expires: row.expiration_date?.slice(0, 10) ?? null,
    lastChecked: row.retrieved_at?.slice(0, 10) ?? null,
    city: cityOf(row),
    profileHref,
    verifiedWithoutPublicProfile: verified && !profileHref,
  };
}

async function loadFloridaFdacsList(kind: FdacsListKind): Promise<FdacsListPayload> {
  const empty: FdacsListPayload = {
    kind,
    href: FDACS_LIST_ROUTES[kind],
    total: 0,
    counts: countCredentialCurrency([]),
    rows: [],
    unavailable: true,
  };
  if (!isSupabaseAdminConfigured()) return empty;
  const db = createAdminClient() as unknown as ListClient;
  const [total, authority] = await Promise.all([exactTotal(db, kind), fetchAuthority(db, kind)]);
  if (total === null || !authority || authority.length !== total) return empty;
  const companyIds = [
    ...new Set(
      authority
        .filter((row) => row.verification_state === 'VERIFIED')
        .map((row) => text(row.company_id))
        .filter(Boolean),
    ),
  ];
  const companies = companyIds.length ? await fetchCompanies(db, companyIds) : new Map<string, CompanyLink>();
  if (!companies) return empty;
  const now = new Date();
  const counts = countCredentialCurrency(
    authority.map((row) => floridaRegistrationCurrency(row, now).currency),
  );
  const rows = authority
    .map((row) => toPublicRow(row, companies, now))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.identifier.localeCompare(b.identifier) || a.id.localeCompare(b.id));
  return { kind, href: FDACS_LIST_ROUTES[kind], total, counts, rows, unavailable: false };
}

export function getFloridaFdacsList(kind: FdacsListKind): Promise<FdacsListPayload> {
  return unstable_cache(() => loadFloridaFdacsList(kind), ['florida-fdacs-list-v3', kind, floridaDate(new Date())], {
    revalidate: REVALIDATE_SEC,
    tags: ['florida-fdacs-list'],
  })();
}
