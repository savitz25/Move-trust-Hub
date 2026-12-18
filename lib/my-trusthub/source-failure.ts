/** Closed code for a Move source failure. The message, SQL text, and record are never returned. */
const KNOWN = new Set([
  'source_busy_retry',
  'invalid_source_record',
  'source_expired',
  'invalid_continuation',
  'invalid_source_ticket',
  'source_role_binding_failed',
  'source_session_affinity_required',
]);

export function sourceFailureCode(error: unknown): string {
  if (!(error instanceof Error)) return 'other';
  if (KNOWN.has(error.message)) return error.message;
  if (error.message === 'timeout exceeded when trying to connect' || error.name === 'TimeoutError') return 'timeout';
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return 'sqlstate_' + code;
  return 'other';
}

const ACTIONS = new Set(['resolve', 'source', 'acknowledge']);

export function moveSourceDiagnostic(request: Request, action: string, error: unknown): void {
  const header = request.headers.get('x-vercel-id') ?? '';
  const requestId = /^[A-Za-z0-9_-]{8,80}$/.test(header) ? header : 'none';
  const safeAction = ACTIONS.has(action) ? action : 'other';
  console.warn(JSON.stringify({
    event: 'my_trusthub_move_source_failure',
    requestId,
    action: safeAction,
    code: sourceFailureCode(error),
  }));
}
