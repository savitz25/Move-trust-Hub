export declare const SAFER_HHG_AUDIT_KEY: '_safer_hhg_audit';
export declare const FMCSA_COMPLAINT_EVIDENCE_KEY: '_fmcsaComplaintEvidence';
export declare const PRESERVED_FMCSA_RAW_KEY_POLICY: Readonly<Record<string, 'carried' | 'writer_wins'>>;
export declare const PRESERVED_FMCSA_RAW_KEYS: readonly string[];
export declare function withoutPreservedFmcsaRawKeys<T>(raw: T): T;
export declare const FMCSA_RAW_WRITE_MAX_ATTEMPTS: number;
export declare const FMCSA_RAW_GUARD_COLUMNS: string;

export declare function normalizeUsdotDigits(value: unknown): string;
export declare function isPlainJsonObject(value: unknown): value is Record<string, unknown>;

export declare function carryForwardPreservedFmcsaRaw<T>(
  previousRaw: unknown,
  nextRaw: T,
  usdots: { previousUsdot: unknown; nextUsdot: unknown; storedCarrierDropped?: boolean }
): T | Record<string, unknown> | null;

/** Minimal supabase-js filter surface the guard uses. */
export interface FmcsaRawGuardQuery {
  eq(column: string, value: unknown): FmcsaRawGuardQuery;
  is(column: string, value: null): FmcsaRawGuardQuery;
  select(columns?: string): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export declare function applyFmcsaRawWriteGuard<Q>(query: Q, expected: FmcsaRawReadRow): Q;

export interface FmcsaRawReadRow {
  usdot_number: string | null | undefined;
  fmcsa_raw: unknown;
  updated_at?: string | null;
  [column: string]: unknown;
}

export interface BuiltFmcsaPatch {
  patch: Record<string, unknown>;
  /** fmcsa_raw to store; undefined leaves it alone. */
  nextRaw?: unknown;
  /** USDOT that nextRaw describes, when it can differ from the stored one. */
  nextUsdot?: string | null;
  /** The stored fmcsa_raw was for another USDOT (FmcsaRawWritePlan.droppedStoredCarrier). */
  storedCarrierDropped?: boolean;
}

export interface GuardedFmcsaWriteResult {
  ok: boolean;
  status: 'updated' | 'skipped' | 'usdot_changed' | 'missing' | 'conflict' | 'error';
  attempts: number;
  error?: string;
  patch?: Record<string, unknown>;
}

export declare function guardedCompanyFmcsaUpdate<Row extends FmcsaRawReadRow>(params: {
  // Any supabase-js client (typed or untyped) or a test double with the same calls.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: { from(table: string): any };
  companyId: string;
  initialRow: Row;
  buildPatch: (
    row: Row
  ) =>
    | BuiltFmcsaPatch
    | null
    | Promise<BuiltFmcsaPatch | null>;
  maxAttempts?: number;
  matchColumn?: string;
}): Promise<GuardedFmcsaWriteResult>;

export declare function guardedSqlFmcsaRawUpdate(params: {
  client: {
    query(
      text: string,
      params?: unknown[]
    ): Promise<{ rowCount?: number | null; rows: Array<Record<string, unknown>> }>;
  };
  companyId: string;
  initialRow: { usdot_number: string | null | undefined; fmcsa_raw: unknown };
  nextRawFor: (row: { usdot_number: string | null | undefined; fmcsa_raw: unknown }) => unknown;
  maxAttempts?: number;
}): Promise<{ ok: boolean; status: string; attempts: number }>;
