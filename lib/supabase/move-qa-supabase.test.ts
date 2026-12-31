import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CANONICAL_SUPABASE_URL,
  MOVE_QA_PROJECT_REF,
  MOVE_QA_SUPABASE_URL,
} from './canonical-project';
import {
  getServiceRoleSupabaseTarget,
  getSupabaseUrl,
  isMoveQaSupabaseAdmitted,
  isSupabaseAdminConfigured,
} from './config';

const PROD = 'arepfylnilkjmyduhwbz';
const QA = MOVE_QA_PROJECT_REF;
const ISO = 'zvoijbohtyuhqfuvteoy';
const OTHER = 'bbbbbbbbbbbbbbbbbbbb';

const KEYS = [
  'VERCEL_ENV',
  'NEXT_PUBLIC_VERCEL_ENV',
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'NEXT_PUBLIC_MOVE_ISOLATED_AUTH_APPROVED',
  'NEXT_PUBLIC_MOVE_ISOLATED_AUTH_ORIGIN',
  'NEXT_PUBLIC_MOVE_QA_AUTH_APPROVED',
  'NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN',
  'MOVE_QA_SUPABASE_APPROVED',
  'ALLOW_NON_CANONICAL_SUPABASE',
  'ENFORCE_CANONICAL_SUPABASE',
  'CI',
] as const;

function jwt(ref: string, role: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ iss: 'supabase', ref, role })).toString('base64url');
  return `${header}.${payload}.sig`;
}

function withEnv(values: Record<string, string | undefined>, run: () => void) {
  const saved = new Map<string, string | undefined>();
  for (const key of KEYS) saved.set(key, process.env[key]);
  for (const key of KEYS) delete process.env[key];
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) process.env[key] = value;
  }
  try {
    run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const previewQa = {
  VERCEL_ENV: 'preview',
  NEXT_PUBLIC_SUPABASE_URL: MOVE_QA_SUPABASE_URL,
  MOVE_QA_SUPABASE_APPROVED: '1',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt(QA, 'anon'),
  SUPABASE_SERVICE_ROLE_KEY: jwt(QA, 'service_role'),
};

test('kqawdozpvoemvwbusrkd is admitted only outside production with flag, URL, and JWT ref', () => {
  withEnv(previewQa, () => {
    assert.equal(isMoveQaSupabaseAdmitted(), true);
    assert.equal(getSupabaseUrl(), MOVE_QA_SUPABASE_URL);
    const target = getServiceRoleSupabaseTarget();
    assert.equal(target?.url, MOVE_QA_SUPABASE_URL);
    assert.equal(target?.key, jwt(QA, 'service_role'));
    assert.equal(isSupabaseAdminConfigured(), true);
  });
  withEnv(
    {
      ...previewQa,
      VERCEL_ENV: undefined,
      NEXT_PUBLIC_VERCEL_ENV: 'preview',
    },
    () => {
      assert.equal(isMoveQaSupabaseAdmitted(), true);
      assert.equal(getServiceRoleSupabaseTarget()?.url, MOVE_QA_SUPABASE_URL);
    }
  );
  withEnv(
    {
      MOVE_QA_SUPABASE_APPROVED: '1',
      NEXT_PUBLIC_SUPABASE_URL: MOVE_QA_SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: jwt(QA, 'service_role'),
    },
    () => {
      assert.equal(isMoveQaSupabaseAdmitted(), true);
      assert.equal(getSupabaseUrl(), MOVE_QA_SUPABASE_URL);
      assert.equal(getServiceRoleSupabaseTarget()?.url, MOVE_QA_SUPABASE_URL);
    }
  );
});

test('MOVE_QA is refused in production even with approval and a matching JWT', () => {
  withEnv(
    {
      ...previewQa,
      VERCEL_ENV: 'production',
    },
    () => {
      assert.equal(isMoveQaSupabaseAdmitted(), false);
      assert.throws(() => getSupabaseUrl(), /must be/);
      assert.equal(getServiceRoleSupabaseTarget(), null);
      assert.equal(isSupabaseAdminConfigured(), false);
    }
  );
});

test('MOVE_QA is refused when MOVE_QA_SUPABASE_APPROVED is unset or not 1', () => {
  for (const flag of [undefined, '', 'true', '0', 'yes']) {
    withEnv(
      {
        ...previewQa,
        MOVE_QA_SUPABASE_APPROVED: flag,
      },
      () => {
        assert.equal(isMoveQaSupabaseAdmitted(), false, String(flag));
        assert.equal(getSupabaseUrl(), undefined, String(flag));
        assert.equal(getServiceRoleSupabaseTarget(), null, String(flag));
      }
    );
  }
  withEnv(
    {
      ...previewQa,
      MOVE_QA_SUPABASE_APPROVED: undefined,
      NEXT_PUBLIC_MOVE_QA_AUTH_APPROVED: '1',
    },
    () => {
      assert.equal(isMoveQaSupabaseAdmitted(), false);
      assert.equal(getServiceRoleSupabaseTarget(), null);
    }
  );
});

test('MOVE_QA is refused on any JWT or URL ref mismatch', () => {
  withEnv(
    {
      ...previewQa,
      SUPABASE_SERVICE_ROLE_KEY: jwt(PROD, 'service_role'),
    },
    () => {
      assert.equal(isMoveQaSupabaseAdmitted(), true);
      assert.equal(getServiceRoleSupabaseTarget(), null);
    }
  );
  withEnv(
    {
      ...previewQa,
      SUPABASE_SERVICE_ROLE_KEY: jwt(ISO, 'service_role'),
    },
    () => {
      assert.equal(getServiceRoleSupabaseTarget(), null);
    }
  );
  withEnv(
    {
      ...previewQa,
      SUPABASE_SERVICE_ROLE_KEY: jwt(OTHER, 'service_role'),
    },
    () => {
      assert.equal(getServiceRoleSupabaseTarget(), null);
    }
  );
  withEnv(
    {
      ...previewQa,
      SUPABASE_SERVICE_ROLE_KEY: jwt(QA, 'anon'),
    },
    () => {
      assert.equal(getServiceRoleSupabaseTarget(), null);
    }
  );
  withEnv(
    {
      VERCEL_ENV: 'preview',
      MOVE_QA_SUPABASE_APPROVED: '1',
      NEXT_PUBLIC_SUPABASE_URL: CANONICAL_SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: jwt(QA, 'service_role'),
    },
    () => {
      assert.equal(isMoveQaSupabaseAdmitted(), false);
      assert.equal(getSupabaseUrl(), CANONICAL_SUPABASE_URL);
      assert.equal(getServiceRoleSupabaseTarget(), null);
    }
  );
});
