/** SAFER retrieval date for data/fmcsa/fl-nj-hhg-authority.json. The file is the source. */
export const HHG_AUTHORITY_SAFER_RETRIEVED_AT = '2026-12-27';

/** SAFER lookup date of the household-goods audit stored in fmcsa_raw._safer_hhg_audit. */
export const SAFER_HHG_AUDIT_RETRIEVED_AT = '2026-12-23';

/** "Has household-goods authority" filter label. The filter reads both sources, so it dates both. */
export const HHG_AUTHORITY_FILTER_LABEL = `Has household-goods authority · SAFER audit ${SAFER_HHG_AUDIT_RETRIEVED_AT}, FL/NJ SAFER ${HHG_AUTHORITY_SAFER_RETRIEVED_AT}`;
