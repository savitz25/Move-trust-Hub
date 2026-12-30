import 'server-only';

import bundle from '@/data/fmcsa/safer-hhg-audit-20261223.json';
import {
  SAFER_HHG_AUDIT_CATEGORIES,
  saferHhgAuditFromRaw,
  type SaferHhgAudit,
  type SaferHhgAuditCategory,
} from '@/lib/fmcsa/household-goods-cargo';
import { matchedFmcsaCarrierRecord } from '@/lib/fmcsa/interstate-authority';
import { normalizedBusinessName } from '@/lib/fmcsa/reviewed-safer-snapshots';

/**
 * MOVE-GOOGLE-SEO-RECOVERY-001 item 2: the Dec 23 2026 SAFER household-goods audit, bundled for
 * read-only labels. The database backfill (supabase/drafts/mth-safer-hhg-backfill-20261223-
 * NOT-APPLIED.sql) is not applied; data/fmcsa/safer-hhg-audit-20261223.json is generated from
 * that draft by scripts/build-safer-hhg-audit-20261223-json.mjs and records its SHA-256.
 *
 * Used only when a row's fmcsa_raw holds no `_safer_hhg_audit` of its own: a stored audit always
 * wins. Keyed by the row's canonical USDOT, the same match the backfill would make. A USDOT the
 * audit did not look up stays unknown; nothing is inferred for it. Server-only: the file is
 * about 470 KB.
 */
type BundleRow = [
  category: string,
  hhgCarrier: string | null,
  hhgBroker: string | null,
  hhgForwarder: string | null,
  usdotStatus: string | null,
  oosDate: string | null,
  saferDataAsOf: string | null,
  lookedUpAt: string | null,
];

const rows = (bundle as unknown as { rows: Record<string, BundleRow> }).rows;

export const SAFER_HHG_AUDIT_BUNDLE_RETRIEVED_AT = (bundle as unknown as { retrievedAt: string }).retrievedAt;

function usdotKey(value: string | null | undefined): string {
  return String(value ?? '').replace(/\D/g, '').replace(/^0+/, '');
}

/** The bundled Dec 23 audit for this USDOT, or null when the audit has no row for it. */
export function bundledSaferHhgAudit(usdot: string | null | undefined): SaferHhgAudit | null {
  const key = usdotKey(usdot);
  if (!key) return null;
  const row = rows[key];
  if (!row) return null;
  const [rawCategory, , , , usdotStatus, , saferDataAsOf, lookedUpAt] = row;
  const category = (SAFER_HHG_AUDIT_CATEGORIES as readonly string[]).includes(rawCategory)
    ? (rawCategory as SaferHhgAuditCategory)
    : 'unclassified';
  return {
    category,
    outOfService: /^out[\s-]*of[\s-]*service$/i.test(String(usdotStatus ?? '').trim()),
    usdot: key,
    lookedUpAt,
    saferDataAsOf,
    usdotStatus: usdotStatus && usdotStatus !== 'None' ? usdotStatus : null,
  };
}

/**
 * The bundled audit for a listing that is this USDOT's own business: the row's FMCSA record must
 * name the row's USDOT, and its legal name or DBA must be the listing or stored legal name (the
 * 001F identity rule). An agent or unrelated row that only carries the number gets nothing, and
 * a row whose identity cannot be confirmed stays unknown.
 */
export function bundledSaferHhgAuditForListing(input: {
  usdot: string | null | undefined;
  fmcsaRaw: unknown;
  name?: string | null;
  fmcsaLegalName?: string | null;
}): SaferHhgAudit | null {
  const record = matchedFmcsaCarrierRecord(input.fmcsaRaw, input.usdot ?? '');
  if (!record) return null;
  const recordNames = [record.legalName, record.dbaName, record.legal_name, record.dba_name]
    .map((value) => normalizedBusinessName(typeof value === 'string' ? value : ''))
    .filter(Boolean);
  const listingNames = [input.name, input.fmcsaLegalName].map(normalizedBusinessName).filter(Boolean);
  if (!listingNames.some((name) => recordNames.includes(name))) return null;
  return bundledSaferHhgAudit(input.usdot);
}

/**
 * The audit for a stored row: its own `_safer_hhg_audit` when present, otherwise the bundled
 * Dec 23 audit for this USDOT's own business. One rule for the directory and for Ask.
 */
export function saferHhgAuditForRow(input: {
  usdot: string | null | undefined;
  fmcsaRaw: unknown;
  name?: string | null;
  fmcsaLegalName?: string | null;
}): SaferHhgAudit | null {
  return saferHhgAuditFromRaw(input.fmcsaRaw, input.usdot ?? null) ?? bundledSaferHhgAuditForListing(input);
}

/** The `_safer_hhg_audit` object the backfill would have stored, for code that reads fmcsa_raw. */
export function bundledSaferHhgAuditPayload(
  usdot: string | null | undefined
): Record<string, unknown> | null {
  const key = usdotKey(usdot);
  const row = key ? rows[key] : undefined;
  if (!row) return null;
  const [category, hhgCarrier, hhgBroker, hhgForwarder, usdotStatus, oosDate, saferDataAsOf, lookedUpAt] = row;
  return {
    category,
    hhg_carrier: hhgCarrier,
    hhg_broker: hhgBroker,
    hhg_forwarder: hhgForwarder,
    usdot_status: usdotStatus,
    oos_date: oosDate,
    safer_data_as_of: saferDataAsOf,
    looked_up_at: lookedUpAt,
    usdot: key,
    source: 'bundled:data/fmcsa/safer-hhg-audit-20261223.json',
  };
}
