/**
 * The one place that writes public.companies.fmcsa_raw for an existing row.
 *
 * Plain ESM with no imports, so TypeScript (`@/lib/fmcsa/fmcsa-raw-write`), Next.js,
 * tsx scripts, and plain `node` scripts (scripts/backfill-active-fmcsa-contact.mjs) all
 * share it. Types: fmcsa-raw-write.d.mts.
 *
 * Two rules:
 * 1. Carry forward. Saved metadata in fmcsa_raw (PRESERVED_FMCSA_RAW_KEY_POLICY) is
 *    copied into the new fmcsa_raw only when the old and new values are both JSON
 *    objects and the normalized USDOT is unchanged. A USDOT change, or a new value that
 *    is not an object (for example NULL), drops it.
 *    - `_safer_hhg_audit` (Dec 23 2026 SAFER HHG audit) is "carried": only the backfill
 *      SQL writes it, so a value in the new fmcsa_raw is ignored and the stored one kept.
 *    - `_fmcsaComplaintEvidence` (PR #290, FMCSA complaints API) is "writer_wins": the
 *      FMCSA refresh writes it, so a value in the new fmcsa_raw wins, and the stored one
 *      is kept only when the new fmcsa_raw has none.
 *    The value itself is planned by planFmcsaRawWrite (complaint-evidence.ts), which also
 *    keeps same-USDOT `_supplemental` lists. Callers plan inside buildPatch, from the row
 *    they are given, so a retry replans from the fresh row.
 * 2. Compare and set. The UPDATE only lands if the row still has the USDOT, the
 *    updated_at version and the audit that the writer read. Otherwise the row is
 *    reread, the patch is rebuilt from the fresh row, and the write is retried, at most
 *    FMCSA_RAW_WRITE_MAX_ATTEMPTS times. If the USDOT changed, or the retries run out,
 *    nothing is written and the result says why.
 *
 * Every row UPDATE fires the companies_updated_at trigger (migration 20260708140000),
 * so updated_at changes whenever fmcsa_raw changes. The audit fingerprint is a second
 * check that does not depend on that trigger.
 */

export const SAFER_HHG_AUDIT_KEY = '_safer_hhg_audit';

/** PR #290: FMCSA complaints-API provenance (lib/fmcsa/complaint-evidence.ts). */
export const FMCSA_COMPLAINT_EVIDENCE_KEY = '_fmcsaComplaintEvidence';

/** fmcsa_raw keys that are saved metadata, not part of an FMCSA payload, and who owns them. */
export const PRESERVED_FMCSA_RAW_KEY_POLICY = Object.freeze({
  [SAFER_HHG_AUDIT_KEY]: 'carried',
  [FMCSA_COMPLAINT_EVIDENCE_KEY]: 'writer_wins',
});

export const PRESERVED_FMCSA_RAW_KEYS = Object.freeze(Object.keys(PRESERVED_FMCSA_RAW_KEY_POLICY));

/** A copy without the saved-metadata keys, for builders that merge a stored fmcsa_raw. */
export function withoutPreservedFmcsaRawKeys(raw) {
  if (!isPlainJsonObject(raw)) return raw;
  const out = { ...raw };
  for (const key of PRESERVED_FMCSA_RAW_KEYS) delete out[key];
  return out;
}

export const FMCSA_RAW_WRITE_MAX_ATTEMPTS = 3;

/** Columns the guarded writer rereads after a lost compare-and-set. */
export const FMCSA_RAW_GUARD_COLUMNS = 'id, usdot_number, fmcsa_raw, updated_at';

/** Digits only, leading zeros removed. '' when there is no number. */
export function normalizeUsdotDigits(value) {
  return String(value ?? '')
    .replace(/\D+/g, '')
    .replace(/^0+/, '');
}

export function isPlainJsonObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * The fmcsa_raw value to write. `nextRaw` is what the writer wants to store.
 * A "carried" key in `nextRaw` is removed first (it may have been copied from another
 * company), then copied back from `previousRaw` when rule 1 allows it. A "writer_wins"
 * key in `nextRaw` stays; when `nextRaw` has none, rule 1 decides whether the stored
 * one is copied. An audit that names a different USDOT is never carried.
 * storedCarrierDropped: the stored FMCSA record itself was for another USDOT. Then only
 * an audit that names this company's USDOT is carried.
 */
export function carryForwardPreservedFmcsaRaw(previousRaw, nextRaw, usdots) {
  if (!isPlainJsonObject(nextRaw)) return nextRaw === undefined ? null : nextRaw;
  const out = { ...nextRaw };
  for (const key of PRESERVED_FMCSA_RAW_KEYS) {
    if (PRESERVED_FMCSA_RAW_KEY_POLICY[key] === 'carried') delete out[key];
  }
  if (!isPlainJsonObject(previousRaw)) return out;

  const previousDot = normalizeUsdotDigits(usdots?.previousUsdot);
  const nextDot = normalizeUsdotDigits(usdots?.nextUsdot);
  if (!previousDot || previousDot !== nextDot) return out;

  for (const key of PRESERVED_FMCSA_RAW_KEYS) {
    if (out[key] !== undefined && out[key] !== null) continue;
    const value = previousRaw[key];
    if (value === undefined || value === null) continue;
    const namedDot =
      key === SAFER_HHG_AUDIT_KEY && isPlainJsonObject(value) && value.usdot != null
        ? normalizeUsdotDigits(value.usdot)
        : null;
    if (namedDot !== null && namedDot !== nextDot) continue;
    if (usdots?.storedCarrierDropped === true && namedDot === null) continue;
    out[key] = value;
  }
  return out;
}

function auditOf(raw) {
  if (!isPlainJsonObject(raw)) return null;
  const audit = raw[SAFER_HHG_AUDIT_KEY];
  return audit === undefined || audit === null ? null : audit;
}

function textOrNull(value) {
  return value === undefined || value === null ? null : String(value);
}

/** Adds the compare-and-set filters for `expected` (the row as the writer read it). */
export function applyFmcsaRawWriteGuard(query, expected) {
  let q = query;
  q = expected.usdot_number == null ? q.is('usdot_number', null) : q.eq('usdot_number', expected.usdot_number);
  if (expected.updated_at !== undefined) {
    q = expected.updated_at == null ? q.is('updated_at', null) : q.eq('updated_at', expected.updated_at);
  }
  const audit = auditOf(expected.fmcsa_raw);
  if (audit === null) {
    q = q.is(`fmcsa_raw->${SAFER_HHG_AUDIT_KEY}`, null);
  } else {
    for (const field of ['source_sha256', 'category']) {
      const value = isPlainJsonObject(audit) ? textOrNull(audit[field]) : null;
      const column = `fmcsa_raw->${SAFER_HHG_AUDIT_KEY}->>${field}`;
      q = value === null ? q.is(column, null) : q.eq(column, value);
    }
  }
  return q;
}

function affectedRows(data) {
  if (Array.isArray(data)) return data.length;
  return data ? 1 : 0;
}

/**
 * Guarded UPDATE of one existing companies row through a supabase-js style client.
 *
 * buildPatch(row) gets the row as last read and returns null (nothing to write) or
 * { patch, nextRaw, nextUsdot?, storedCarrierDropped? }. patch must not contain fmcsa_raw. nextRaw is the
 * fmcsa_raw the writer wants (undefined = leave fmcsa_raw alone). Carry-forward compares
 * the stored USDOT with nextUsdot when given (the USDOT nextRaw describes), else with
 * patch.usdot_number when the patch sets it, else the stored USDOT.
 *
 * Returns { ok, status, attempts, error?, patch? } with status one of
 * updated | skipped | usdot_changed | missing | conflict | error.
 */
export async function guardedCompanyFmcsaUpdate({
  client,
  companyId,
  initialRow,
  buildPatch,
  maxAttempts = FMCSA_RAW_WRITE_MAX_ATTEMPTS,
  matchColumn = 'id',
}) {
  if (!initialRow || initialRow.fmcsa_raw === undefined || !('usdot_number' in initialRow)) {
    throw new Error('guardedCompanyFmcsaUpdate: initialRow must include usdot_number and fmcsa_raw');
  }
  const originalDot = normalizeUsdotDigits(initialRow.usdot_number);
  let expected = initialRow;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const built = await buildPatch(expected);
    if (!built) return { ok: true, status: 'skipped', attempts: attempt };
    if (built.patch && Object.prototype.hasOwnProperty.call(built.patch, 'fmcsa_raw')) {
      throw new Error('guardedCompanyFmcsaUpdate: return fmcsa_raw as nextRaw, not in patch');
    }
    const patch = { ...(built.patch ?? {}) };
    if (built.nextRaw !== undefined) {
      patch.fmcsa_raw = carryForwardPreservedFmcsaRaw(expected.fmcsa_raw, built.nextRaw, {
        previousUsdot: expected.usdot_number,
        nextUsdot:
          built.nextUsdot !== undefined && built.nextUsdot !== null && built.nextUsdot !== ''
            ? built.nextUsdot
            : Object.prototype.hasOwnProperty.call(patch, 'usdot_number')
              ? patch.usdot_number
              : expected.usdot_number,
        storedCarrierDropped: built.storedCarrierDropped === true,
      });
    }

    const query = applyFmcsaRawWriteGuard(
      client.from('companies').update(patch).eq(matchColumn, companyId),
      expected
    );
    const { data, error } = await query.select('id');
    if (error) return { ok: false, status: 'error', attempts: attempt, error: error.message };
    if (affectedRows(data) > 0) return { ok: true, status: 'updated', attempts: attempt, patch };

    const { data: fresh, error: rereadError } = await client
      .from('companies')
      .select(FMCSA_RAW_GUARD_COLUMNS)
      .eq(matchColumn, companyId)
      .maybeSingle();
    if (rereadError) return { ok: false, status: 'error', attempts: attempt, error: rereadError.message };
    if (!fresh) return { ok: false, status: 'missing', attempts: attempt, error: 'company row is gone' };
    if (normalizeUsdotDigits(fresh.usdot_number) !== originalDot) {
      return {
        ok: false,
        status: 'usdot_changed',
        attempts: attempt,
        error: `USDOT changed from ${originalDot || 'none'} to ${normalizeUsdotDigits(fresh.usdot_number) || 'none'} after it was read; not written`,
      };
    }
    expected = { ...expected, ...fresh };
  }
  return {
    ok: false,
    status: 'conflict',
    attempts: maxAttempts,
    error: `fmcsa_raw kept changing while it was being written; not written after ${maxAttempts} attempts`,
  };
}

/**
 * The same guarded write for a node-postgres style client (`client.query(text, params)`),
 * used by SQL scripts. The compare is on the full stored fmcsa_raw value and the USDOT.
 * nextRawFor(row) returns the fmcsa_raw the script wants for that row.
 */
export async function guardedSqlFmcsaRawUpdate({
  client,
  companyId,
  initialRow,
  nextRawFor,
  maxAttempts = FMCSA_RAW_WRITE_MAX_ATTEMPTS,
}) {
  const originalDot = normalizeUsdotDigits(initialRow.usdot_number);
  let expected = initialRow;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const next = carryForwardPreservedFmcsaRaw(expected.fmcsa_raw, nextRawFor(expected), {
      previousUsdot: expected.usdot_number,
      nextUsdot: expected.usdot_number,
    });
    const result = await client.query(
      `UPDATE public.companies
          SET fmcsa_raw = $2::jsonb
        WHERE id = $1
          AND fmcsa_raw IS NOT DISTINCT FROM $3::jsonb
          AND usdot_number IS NOT DISTINCT FROM $4`,
      [
        companyId,
        next === null ? null : JSON.stringify(next),
        expected.fmcsa_raw === null || expected.fmcsa_raw === undefined ? null : JSON.stringify(expected.fmcsa_raw),
        expected.usdot_number ?? null,
      ]
    );
    if ((result.rowCount ?? 0) > 0) return { ok: true, status: 'updated', attempts: attempt };
    const reread = await client.query(
      'SELECT id, usdot_number, fmcsa_raw FROM public.companies WHERE id = $1',
      [companyId]
    );
    const fresh = reread.rows[0];
    if (!fresh) return { ok: false, status: 'missing', attempts: attempt };
    if (normalizeUsdotDigits(fresh.usdot_number) !== originalDot) {
      return { ok: false, status: 'usdot_changed', attempts: attempt };
    }
    expected = fresh;
  }
  return { ok: false, status: 'conflict', attempts: maxAttempts };
}
