import 'server-only';

import { createClient } from '@supabase/supabase-js';
import { getCounty } from '@/lib/local-movers/geography';
import { getCountyPath } from '@/lib/local-movers/paths';
import { parseHeadquarters } from '@/lib/local-movers/parse-headquarters';
import { resolveHeadquartersCounty } from '@/lib/local-movers/resolve-headquarters-county';
import { getLocalState } from '@/lib/local-movers/states';
import { profileIndexDecision } from '@/lib/seo/profile-index-policy';
import { getSupabaseAnonKey, getSupabaseUrl } from '@/lib/supabase/config';
import { mapCompanyRow } from '@/lib/supabase/queries/companies';
import type { Database } from '@/types/supabase';
import type { Company } from '@/types';
import { selectProfilePeers, type ProfilePeer } from '@/components/company/profile-facts-copy';

const PEER_LIMIT = 40;
const VISIBLE_PUBLICATION = 'publication_state.is.null,publication_state.not.in.(REVIEW_REQUIRED,INACTIVE,INGESTED,CLASSIFIED)';

const PEER_COLUMNS = [
  'id',
  'slug',
  'name',
  'headquarters',
  'usdot_number',
  'mc_number',
  'fmcsa_legal_name',
  'entity_type',
  'services',
  'authority_active',
  'out_of_service',
  'fmcsa_last_checked',
  'publication_state',
  'indexable',
  'service_scope',
  'coverage_counties',
  'audit:fmcsa_raw->_safer_hhg_audit',
  'cargo:fmcsa_raw->_supplemental->cargoCarried',
  'broker_status:fmcsa_raw->>brokerAuthorityStatus',
  'broker_authority:fmcsa_raw->>brokerAuthority',
].join(', ');

function escapeIlike(value: string): string {
  return value.replace(/[%_\\]/g, '');
}

function anonClient() {
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();
  if (!url || !anonKey) return null;
  return createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function rowToPeer(row: Record<string, unknown>): ProfilePeer | null {
  const raw: Record<string, unknown> = {};
  if (row.audit && typeof row.audit === 'object') raw._safer_hhg_audit = row.audit;
  if (row.cargo != null) raw._supplemental = { cargoCarried: row.cargo };
  if (typeof row.broker_status === 'string' && row.broker_status) {
    raw.brokerAuthorityStatus = row.broker_status;
  }
  if (typeof row.broker_authority === 'string' && row.broker_authority) {
    raw.brokerAuthority = row.broker_authority;
  }
  try {
    const company = mapCompanyRow({
      ...row,
      fmcsa_raw: Object.keys(raw).length ? raw : null,
    });
    return {
      name: company.name,
      slug: company.slug,
      group: profileIndexDecision(company).group,
    };
  } catch {
    return null;
  }
}

async function loadCityPeers(company: Pick<Company, 'slug' | 'headquarters'>): Promise<ProfilePeer[]> {
  const parsed = parseHeadquarters(company.headquarters);
  const city = escapeIlike(parsed.city.trim());
  const stateCode = parsed.stateCode;
  if (!city || !stateCode) return [];
  const supabase = anonClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from('companies')
    .select(PEER_COLUMNS)
    .ilike('headquarters', `%${city}, ${stateCode}%`)
    .eq('authority_active', true)
    .eq('out_of_service', false)
    .or(VISIBLE_PUBLICATION)
    .order('name', { ascending: true })
    .limit(PEER_LIMIT);

  if (error || !data) return [];
  const peers = (data as unknown as Record<string, unknown>[])
    .map(rowToPeer)
    .filter((peer): peer is ProfilePeer => peer != null);
  return selectProfilePeers(peers, company.slug, 6);
}

function countyLink(headquarters: string | null | undefined): { href: string; label: string } | null {
  const resolved = resolveHeadquartersCounty(headquarters);
  if (!resolved.countyResolved || !resolved.stateSlug || !resolved.countySlug) return null;
  const county = getCounty(resolved.stateSlug, resolved.countySlug);
  if (!county) return null;
  const stateName = getLocalState(resolved.stateSlug)?.name;
  const label = stateName ? `${county.name}, ${stateName}` : county.name;
  return { href: getCountyPath(resolved.stateSlug, resolved.countySlug), label };
}

/** Plain anchors: this company's county, and other group-A movers in the same city. */
export async function CompanyProfilePlaceLinks({
  company,
}: {
  company: Pick<Company, 'slug' | 'name' | 'headquarters'>;
}) {
  const county = countyLink(company.headquarters);
  const city = parseHeadquarters(company.headquarters).city.trim();
  let peers: ProfilePeer[] = [];
  try {
    peers = await loadCityPeers(company);
  } catch {
    peers = [];
  }
  if (!county && peers.length === 0) return null;

  return (
    <section className="mb-6 text-sm" aria-label="Nearby research links" data-company-facts="places">
      {county ? (
        <p>
          <a href={county.href} className="font-medium text-primary underline underline-offset-2">
            {county.label} mover guide
          </a>
        </p>
      ) : null}
      {peers.length > 0 && city ? (
        <div className={county ? 'mt-3' : undefined}>
          <h2 className="text-base font-semibold text-[#0A2540]">Other movers in {city}</h2>
          <ul className="mt-1 space-y-1">
            {peers.map((peer) => (
              <li key={peer.slug}>
                <a
                  href={`/companies/${peer.slug}`}
                  className="text-primary underline underline-offset-2"
                >
                  {peer.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
