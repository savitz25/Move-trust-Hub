/**
 * The narrow read behind the mover link lists: the plain columns and the parts of the FMCSA
 * record that decide whether a company is listed, its role, its name and its place.
 * No description, complaint, insurance or stored third-party column is read.
 */

const RAW_COLUMN = 'fmcsa_raw';

const PLAIN_COLUMNS = [
  'id',
  'slug',
  'name',
  'headquarters',
  'physical_address',
  'usdot_number',
  'mc_number',
  'data_hash',
  'fmcsa_legal_name',
  'entity_type',
  'services',
  'specialties',
  'coverage',
  'authority_active',
  'out_of_service',
  'fmcsa_last_checked',
  'fmcsa_safety_rating',
  'publication_state',
  'indexable',
  'service_scope',
  'coverage_counties',
];

/** Paths inside the stored FMCSA record. A nested carrier object is read whole; it is rare. */
export const MOVER_LINK_RAW_PATHS: readonly (readonly string[])[] = [
  ['_safer_hhg_audit'],
  ['_supplemental', 'cargoCarried'],
  ['_supplemental', 'authority'],
  ['_supplemental', 'oos'],
  ['carrier'],
  ['content', 'carrier'],
  ['content', 'dotNumber'],
  ['content', 'dot_number'],
  ...[
    'dotNumber',
    'dot_number',
    'usdot',
    'dbaName',
    'dba_name',
    'doingBusinessAsName',
    'legalName',
    'legal_name',
    'name',
    'statusCode',
    'allowedToOperate',
    'allowToOperate',
    'oosDate',
    'outOfService',
    'commonAuthorityStatus',
    'contractAuthorityStatus',
    'brokerAuthorityStatus',
    'brokerAuthority',
    'censusTypeId',
    'entityType',
    'entity_type',
    'carrierOperation',
    'cargoCarried',
    'docketNumber',
    'mcNumber',
    'mc_number',
    'phyStreet',
    'phyCity',
    'phyState',
    'phyStateCode',
    'phyZipcode',
    'phyZip',
  ].map((key) => [key]),
];

const alias = (index: number) => `r${index}`;

export const MOVER_LINK_COLUMNS = [
  ...PLAIN_COLUMNS,
  ...MOVER_LINK_RAW_PATHS.map((path, index) => `${alias(index)}:${[RAW_COLUMN, ...path].join('->')}`),
].join(', ');

/** Puts the selected paths back where the company mapper reads them. */
export function moverLinkRow(selected: Record<string, unknown>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const column of PLAIN_COLUMNS) row[column] = selected[column];
  const record: Record<string, unknown> = {};
  MOVER_LINK_RAW_PATHS.forEach((path, index) => {
    const value = selected[alias(index)];
    if (value === null || value === undefined) return;
    let target = record;
    for (const key of path.slice(0, -1)) {
      target = (target[key] ??= {}) as Record<string, unknown>;
    }
    target[path[path.length - 1]!] = value;
  });
  row[RAW_COLUMN] = Object.keys(record).length ? record : null;
  return row;
}
