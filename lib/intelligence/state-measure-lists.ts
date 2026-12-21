/**
 * List pages for acquired state measures. Each list renders the accepted rows
 * behind one homepage number, at that number's grain. A row is an official
 * source row or identity, not a unique company, not FMCSA interstate
 * authority, and not a ranking.
 */
import network from '@/data/home/move-network-metrics-v1.json';
import orRoster from '@/lib/oregon-intelligence/accepted-roster.json';
import orSnapshot from '@/lib/oregon-intelligence/accepted-snapshot.json';
import ncRoster from '@/lib/north-carolina-intelligence/accepted-roster.json';
import ncSnapshot from '@/lib/north-carolina-intelligence/accepted-snapshot.json';
import gaRoster from '@/lib/georgia-intelligence/accepted-roster.json';
import maRoster from '@/lib/massachusetts-intelligence/accepted-roster.json';
import maSnapshot from '@/lib/massachusetts-intelligence/accepted-snapshot.json';
import nvRoster from '@/lib/nevada-intelligence/accepted-roster.json';
import nvSnapshot from '@/lib/nevada-intelligence/accepted-snapshot.json';
import { GA_DPS_LIST } from '@/lib/georgia-intelligence/publication';

export type StateMeasureListRow = {
  key: string;
  name: string;
  secondaryName?: string | null;
  identifier: string;
  status: string | null;
  detail?: string | null;
};

export type StateMeasureList = {
  metricKey: string;
  path: string;
  statePath: string;
  stateName: string;
  title: string;
  description: string;
  identifierLabel: string;
  statusLabel: string;
  detailLabel?: string;
  grainLabel: string;
  doesNotCount: string[];
  excludedNote?: string;
  sourceAgency: string;
  sourceUrl: string;
  rows: StateMeasureListRow[];
};

type Metric = { key: string; value: number | null; sourceAsOf?: string | null; snapshotAsOf?: string | null };
const metrics = (network as unknown as { metrics: Metric[] }).metrics;

export function homepageMetric(key: string): Metric {
  const metric = metrics.find((m) => m.key === key);
  if (!metric) throw new Error(`Homepage metric ${key} missing`);
  return metric;
}

const COMMON_NOT = ['Not unique companies.', 'Not FMCSA interstate movers or USDOT authority.', 'Not a ranking, rating, or recommendation.'];
const byName = (a: StateMeasureListRow, b: StateMeasureListRow) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.identifier.localeCompare(b.identifier);

function oregon(): StateMeasureList {
  const rows = (orRoster as { rows: Array<{ sharepointItemId: number; title: string; certificateNumber: string | null; authorizedServiceText: string }> }).rows
    .map((r) => ({ key: `or-${r.sharepointItemId}`, name: r.title, identifier: r.certificateNumber ?? 'Not printed', status: r.authorizedServiceText || null }))
    .sort(byName);
  return {
    metricKey: 'or_odot_authorized_hhg_list_rows',
    path: '/oregon/authorized',
    statePath: '/oregon',
    stateName: 'Oregon',
    title: 'Oregon ODOT CCD authorized household-goods list rows',
    description: 'Every row on the Oregon ODOT Commerce and Compliance Division authorized household-goods movers list, as acquired. Not unique companies, not FMCSA interstate movers, and not a ranking.',
    identifierLabel: 'Certificate number',
    statusLabel: 'Authorized service (as listed)',
    grainLabel: 'One row per entry on the ODOT CCD authorized household-goods list.',
    doesNotCount: [...COMMON_NOT, 'Not a statewide service territory.'],
    sourceAgency: 'Oregon ODOT Commerce and Compliance Division',
    sourceUrl: orSnapshot.regulator.roster_url,
    rows,
  };
}

const NC_STATUS: Record<string, string> = { AUTHORIZED_AS_LISTED: 'Authorized as listed', TEMPORARILY_SUSPENDED: 'Temporarily suspended' };

function northCarolina(): StateMeasureList {
  const rows = (ncRoster as { rows: Array<{ cNumber: string; tNumber: string; name: string; status: string }> }).rows
    .map((r) => ({ key: `nc-${r.cNumber}`, name: r.name, identifier: r.cNumber, status: NC_STATUS[r.status] ?? r.status, detail: r.tNumber || null }))
    .sort(byName);
  return {
    metricKey: 'nc_ncuc_hhg_c_number_identities',
    path: '/north-carolina/c-numbers',
    statePath: '/north-carolina',
    stateName: 'North Carolina',
    title: 'North Carolina NCUC household-goods C-number identities',
    description: 'Each household-goods C-number on the North Carolina Utilities Commission carrier list, as acquired. Not unique companies, not FMCSA interstate movers, and not a ranking.',
    identifierLabel: 'C-number',
    statusLabel: 'Status on the NCUC list',
    detailLabel: 'T-number (docket)',
    grainLabel: 'One row per distinct NCUC household-goods C-number.',
    doesNotCount: COMMON_NOT,
    sourceAgency: 'North Carolina Utilities Commission',
    sourceUrl: ncSnapshot.regulator.list_url,
    rows,
  };
}

function georgia(): StateMeasureList {
  const source = (gaRoster as { rows: Array<{ mca: string; legalName: string; city: string; state: string }> }).rows;
  const groups = new Map<string, typeof source>();
  let missing = 0;
  for (const row of source) {
    if (!row.mca) { missing += 1; continue; }
    groups.set(row.mca, [...(groups.get(row.mca) ?? []), row]);
  }
  const rows = [...groups.entries()].map(([mca, list]) => {
    const names = [...new Set(list.map((r) => r.legalName))];
    const cities = [...new Set(list.map((r) => [r.city, r.state].filter(Boolean).join(', ')).filter(Boolean))];
    return {
      key: `ga-${mca}`,
      name: names[0],
      secondaryName: names.length > 1 ? `Also listed as: ${names.slice(1).join('; ')}` : null,
      identifier: mca,
      status: 'Listed on the DPS licensed household-goods movers list',
      detail: `${list.length} location row${list.length === 1 ? '' : 's'}${cities.length ? ` · ${cities.join('; ')}` : ''}`,
    };
  }).sort(byName);
  return {
    metricKey: 'ga_dps_hhg_mca_identities',
    path: '/georgia/mca',
    statePath: '/georgia',
    stateName: 'Georgia',
    title: 'Georgia DPS household-goods MCA identities',
    description: 'Each distinct MCA number on the Georgia Department of Public Safety licensed household-goods movers list, as acquired. Not location rows, not unique companies, not FMCSA interstate movers, and not a ranking.',
    identifierLabel: 'MCA number (as printed)',
    statusLabel: 'Source status',
    detailLabel: 'Location rows on the list',
    grainLabel: 'One row per distinct MCA number. Listing rows that share an MCA number are grouped.',
    doesNotCount: [...COMMON_NOT, 'Not location rows. The list has more location rows than MCA numbers.', 'Not an Active/Inactive status column. The source list does not print one.'],
    excludedNote: missing ? `${missing} listing row${missing === 1 ? '' : 's'} printed without an MCA number ${missing === 1 ? 'is' : 'are'} not an MCA identity and ${missing === 1 ? 'is' : 'are'} not shown here.` : undefined,
    sourceAgency: 'Georgia Department of Public Safety',
    sourceUrl: GA_DPS_LIST,
    rows,
  };
}

function massachusetts(): StateMeasureList {
  const source = (maRoster as { rows: Array<{ certificate: string | null; companyName: string; dba: string | null; city: string; businessState: string; tariffLabel: string }> }).rows;
  const missing = source.filter((r) => !r.certificate).length;
  const rows = source.filter((r) => r.certificate).map((r) => ({
    key: `ma-${r.certificate}`,
    name: r.companyName,
    secondaryName: r.dba ? `DBA ${r.dba}` : null,
    identifier: r.certificate as string,
    status: r.tariffLabel || null,
    detail: [r.city, r.businessState].filter(Boolean).join(', ') || null,
  })).sort(byName);
  return {
    metricKey: 'ma_dpu_hhg_certificate_identities',
    path: '/massachusetts/certificates',
    statePath: '/massachusetts',
    stateName: 'Massachusetts',
    title: 'Massachusetts DPU household-goods certificate identities',
    description: 'Each distinct DPU certificate number on the Massachusetts Department of Public Utilities list of regulated moving companies, as acquired. Not unique companies, not FMCSA interstate movers, and not a ranking.',
    identifierLabel: 'DPU certificate',
    statusLabel: 'Tariff status (as listed)',
    detailLabel: 'Business address city',
    grainLabel: 'One row per distinct DPU certificate number.',
    doesNotCount: [...COMMON_NOT, 'A business address is not a service area.'],
    excludedNote: missing ? `${missing} list row${missing === 1 ? '' : 's'} printed without a certificate number ${missing === 1 ? 'is' : 'are'} not a certificate identity and ${missing === 1 ? 'is' : 'are'} not shown here.` : undefined,
    sourceAgency: 'Massachusetts Department of Public Utilities, Transportation Oversight Division',
    sourceUrl: maSnapshot.regulator.list_url,
    rows,
  };
}

function nevada(): StateMeasureList {
  const rows = (nvRoster as { rows: Array<{ cpcn: string; carrierName: string; dba: string | null; ntaActiveListStatus: string | null }> }).rows.map((r) => ({
    key: `nv-${r.cpcn}`,
    name: r.carrierName,
    secondaryName: r.dba ? `DBA ${r.dba}` : null,
    identifier: r.cpcn,
    status: r.ntaActiveListStatus ? `NTA Active Certificates list: ${r.ntaActiveListStatus}` : 'Certificate document only; not on the NTA Active Certificates list',
  })).sort(byName);
  return {
    metricKey: 'nv_nta_hhg_cpcn_identities',
    path: '/nevada/cpcn',
    statePath: '/nevada',
    stateName: 'Nevada',
    title: 'Nevada NTA household-goods CPCN identities',
    description: 'Each distinct household-goods CPCN identity in the Nevada Transportation Authority sources, as acquired. Not unique companies, not FMCSA interstate movers, and not a ranking.',
    identifierLabel: 'CPCN (as NTA prints it)',
    statusLabel: 'NTA source status',
    grainLabel: 'One row per distinct NTA household-goods CPCN identity.',
    doesNotCount: COMMON_NOT,
    sourceAgency: 'Nevada Transportation Authority',
    sourceUrl: nvSnapshot.regulator.directory_url,
    rows,
  };
}

export const STATE_MEASURE_LISTS = {
  or_odot_authorized_hhg_list_rows: oregon(),
  nc_ncuc_hhg_c_number_identities: northCarolina(),
  ga_dps_hhg_mca_identities: georgia(),
  ma_dpu_hhg_certificate_identities: massachusetts(),
  nv_nta_hhg_cpcn_identities: nevada(),
} as const satisfies Record<string, StateMeasureList>;

export type StateMeasureListKey = keyof typeof STATE_MEASURE_LISTS;

/** Homepage "View now" destinations for measures that have a list page. */
export const STATE_MEASURE_LIST_DESTINATIONS: Record<string, string> = Object.fromEntries(
  Object.values(STATE_MEASURE_LISTS).map((list) => [list.metricKey, list.path]),
);
