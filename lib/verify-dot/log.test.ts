import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

let adminConfigured = false;
let anonConfigured = false;
const insertedRows: Array<Record<string, unknown>> = [];
const logs: Array<{ event: string; context?: Record<string, unknown> }> = [];

mock.module('@/lib/supabase/config', {
  namedExports: {
    isSupabaseAdminConfigured: () => adminConfigured,
    isSupabaseConfigured: () => anonConfigured,
  },
});

function client() {
  return {
    from() {
      return {
        async insert(row: Record<string, unknown>) {
          insertedRows.push(row);
          return { error: null };
        },
      };
    },
  };
}

mock.module('@/lib/supabase/admin', {
  namedExports: { createAdminClient: client },
});

mock.module('@/lib/supabase/server', {
  namedExports: { createClient: async () => client() },
});

mock.module('@/lib/logging/logger', {
  namedExports: {
    logger: {
      info(event: string, context?: Record<string, unknown>) {
        logs.push({ event, context });
      },
      warn() {},
      error() {},
    },
  },
});

const logModulePromise = import('./log');

function assertSafeLog(context: Record<string, unknown> | undefined) {
  assert.ok(context);
  assert.equal('dotNumber' in context, false);
  assert.equal('dot_number' in context, false);
  assert.equal('userIp' in context, false);
  assert.equal('user_ip' in context, false);
}

test('admin success logs only non-sensitive fields', async () => {
  const { logDotVerification } = await logModulePromise;
  adminConfigured = true;
  anonConfigured = false;
  insertedRows.length = 0;
  logs.length = 0;

  assert.deepEqual(
    await logDotVerification({
      dotNumber: '76235',
      numberType: 'DOT',
      sourcePage: '/verify-dot',
      userIp: '203.0.113.10',
    }),
    { logged: true },
  );
  assert.deepEqual(insertedRows[0], {
    dot_number: '76235',
    number_type: 'DOT',
    source_page: '/verify-dot',
    user_ip: '203.0.113.10',
  });
  assertSafeLog(logs[0]?.context);
  assert.deepEqual(logs[0], {
    event: 'dot.verification_logged',
    context: { numberType: 'DOT', source: '/verify-dot' },
  });
});

test('anonymous success logs only non-sensitive fields', async () => {
  const { logDotVerification } = await logModulePromise;
  adminConfigured = false;
  anonConfigured = true;
  insertedRows.length = 0;
  logs.length = 0;

  assert.deepEqual(
    await logDotVerification({
      dotNumber: '614506',
      numberType: 'DOT',
      sourcePage: '/ask',
      userIp: '198.51.100.22',
    }),
    { logged: true },
  );
  assert.deepEqual(insertedRows[0], {
    dot_number: '614506',
    number_type: 'DOT',
    source_page: '/ask',
    user_ip: '198.51.100.22',
  });
  assertSafeLog(logs[0]?.context);
  assert.deepEqual(logs[0], {
    event: 'dot.verification_logged',
    context: { numberType: 'DOT', source: '/ask', path: 'anon' },
  });
});
