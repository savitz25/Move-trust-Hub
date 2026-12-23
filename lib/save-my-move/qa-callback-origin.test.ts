import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  CANONICAL_SUPABASE_URL,
  ISOLATED_MOVE_BROWSER_SUPABASE_URL,
  MOVE_QA_SUPABASE_URL,
  PROPOSED_MOVE_QA_LOOPBACK_ORIGIN,
} from '../supabase/canonical-project.ts';
import {
  approvedMoveQaAuthOrigin,
  authCallbackUrl,
  ensureProductionOAuthUrl,
  moveAuthSiteOrigin,
  productionAuthRedirect,
} from './redirect.ts';

const PRODUCTION_CALLBACK = 'https://www.movetrusthub.com/auth/callback';
const QA_CALLBACK = `${PROPOSED_MOVE_QA_LOOPBACK_ORIGIN}/auth/callback`;

const ENV_KEYS = [
  'NODE_ENV',
  'VERCEL_ENV',
  'NEXT_PUBLIC_VERCEL_ENV',
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_MOVE_ISOLATED_AUTH_APPROVED',
  'NEXT_PUBLIC_MOVE_ISOLATED_AUTH_ORIGIN',
  'NEXT_PUBLIC_MOVE_QA_AUTH_APPROVED',
  'NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN',
  'ALLOW_NON_CANONICAL_SUPABASE',
] as const;

function withEnv(values: Record<string, string | undefined>, run: () => void): void {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) saved.set(key, process.env[key]);
  for (const key of ENV_KEYS) delete process.env[key];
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

const production = {
  NODE_ENV: 'production',
  VERCEL_ENV: 'production',
  NEXT_PUBLIC_SUPABASE_URL: CANONICAL_SUPABASE_URL,
};

const qa = {
  NODE_ENV: 'production',
  NEXT_PUBLIC_SUPABASE_URL: MOVE_QA_SUPABASE_URL,
  NEXT_PUBLIC_MOVE_QA_AUTH_APPROVED: '1',
  NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: PROPOSED_MOVE_QA_LOOPBACK_ORIGIN,
  ALLOW_NON_CANONICAL_SUPABASE: '1',
};

function poisonedRequest(): Request {
  return new Request('https://www.movetrusthub.com/auth/callback?next=%2Fmy-move', {
    headers: {
      host: 'www.movetrusthub.com',
      'x-forwarded-host': 'evil.example, www.movetrusthub.com',
      'x-forwarded-proto': 'https',
    },
  });
}

test('production callback origin is unchanged and ignores forwarded hosts', () => {
  withEnv(production, () => {
    assert.equal(authCallbackUrl(), PRODUCTION_CALLBACK);
    assert.equal(moveAuthSiteOrigin(), 'https://www.movetrusthub.com');
    assert.equal(
      productionAuthRedirect('/my-move', poisonedRequest()),
      'https://www.movetrusthub.com/my-move'
    );
    assert.equal(approvedMoveQaAuthOrigin(), null);
    const oauth = ensureProductionOAuthUrl(
      'https://project.supabase.co/auth/v1/authorize?redirect_to=' +
        encodeURIComponent('http://127.0.0.1:3000/auth/callback?next=%2Fportal')
    );
    assert.equal(oauth.includes('127.0.0.1'), false);
    assert.match(oauth, /redirect_to=https%3A%2F%2Fwww\.movetrusthub\.com%2Fauth%2Fcallback%3Fnext%3D/);
  });
});

test('stray QA origin settings do not change a production deployment', () => {
  withEnv(
    {
      ...production,
      NEXT_PUBLIC_MOVE_QA_AUTH_APPROVED: '1',
      NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: PROPOSED_MOVE_QA_LOOPBACK_ORIGIN,
    },
    () => {
      assert.equal(authCallbackUrl(), PRODUCTION_CALLBACK);
      assert.equal(productionAuthRedirect('/auth/confirm', poisonedRequest()), 'https://www.movetrusthub.com/auth/confirm');
    }
  );
});

test('isolated MOVE_QA uses only the proposed loopback callback', () => {
  withEnv(qa, () => {
    assert.equal(approvedMoveQaAuthOrigin(), PROPOSED_MOVE_QA_LOOPBACK_ORIGIN);
    assert.equal(authCallbackUrl(), QA_CALLBACK);
    assert.equal(moveAuthSiteOrigin(), PROPOSED_MOVE_QA_LOOPBACK_ORIGIN);
    assert.equal(
      productionAuthRedirect('/auth/confirm', poisonedRequest()),
      `${PROPOSED_MOVE_QA_LOOPBACK_ORIGIN}/auth/confirm`
    );
    assert.equal(
      productionAuthRedirect('/auth/network-handoff', poisonedRequest()),
      `${PROPOSED_MOVE_QA_LOOPBACK_ORIGIN}/auth/network-handoff`
    );
    const rewritten = ensureProductionOAuthUrl(
      `${MOVE_QA_SUPABASE_URL}/auth/v1/authorize?redirect_to=` +
        encodeURIComponent(PRODUCTION_CALLBACK)
    );
    assert.equal(rewritten.includes('movetrusthub.com'), false);
    assert.match(rewritten, /redirect_to=http%3A%2F%2F127\.0\.0\.1%3A3411%2Fauth%2Fcallback/);
    const kept = ensureProductionOAuthUrl(
      `${MOVE_QA_SUPABASE_URL}/auth/v1/authorize?redirect_to=` +
        encodeURIComponent(`${QA_CALLBACK}?next=%2Fmy-move`)
    );
    assert.match(kept, /127\.0\.0\.1%3A3411%2Fauth%2Fcallback%3Fnext%3D%252Fmy-move/);
    const phish = ensureProductionOAuthUrl(
      `${MOVE_QA_SUPABASE_URL}/auth/v1/authorize?redirect_to=` +
        encodeURIComponent(`${PROPOSED_MOVE_QA_LOOPBACK_ORIGIN}/phish`)
    );
    assert.equal(phish.includes('phish'), false);
    assert.match(phish, /auth%2Fcallback/);
    assert.throws(() => ensureProductionOAuthUrl('not a url'), /could not be validated/);
  });
});

test('MOVE_QA rejects missing, invalid, and cross-environment origins', () => {
  const rejected: Array<Record<string, string | undefined>> = [
    { ...qa, NEXT_PUBLIC_MOVE_QA_AUTH_APPROVED: undefined },
    { ...qa, NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: undefined },
    { ...qa, NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: 'http://localhost:3411' },
    { ...qa, NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: 'http://127.0.0.1:3410' },
    { ...qa, NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: 'http://127.0.0.1:3000' },
    { ...qa, NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: 'https://127.0.0.1:3411' },
    { ...qa, NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: 'http://127.0.0.1:3411/auth/callback' },
    { ...qa, NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: 'http://user:pass@127.0.0.1:3411' },
    { ...qa, NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: 'https://www.movetrusthub.com' },
    { ...qa, NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: 'http://evil.example:3411' },
    {
      NODE_ENV: 'production',
      NEXT_PUBLIC_SUPABASE_URL: CANONICAL_SUPABASE_URL,
      NEXT_PUBLIC_MOVE_QA_AUTH_APPROVED: '1',
      NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: PROPOSED_MOVE_QA_LOOPBACK_ORIGIN,
    },
    {
      NODE_ENV: 'production',
      NEXT_PUBLIC_SUPABASE_URL: ISOLATED_MOVE_BROWSER_SUPABASE_URL,
      NEXT_PUBLIC_MOVE_ISOLATED_AUTH_APPROVED: '1',
      NEXT_PUBLIC_MOVE_ISOLATED_AUTH_ORIGIN: 'https://move-preview.example.com',
      NEXT_PUBLIC_MOVE_QA_AUTH_APPROVED: '1',
      NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: PROPOSED_MOVE_QA_LOOPBACK_ORIGIN,
    },
    {
      NODE_ENV: 'production',
      VERCEL_ENV: 'production',
      NEXT_PUBLIC_SUPABASE_URL: MOVE_QA_SUPABASE_URL,
      NEXT_PUBLIC_MOVE_QA_AUTH_APPROVED: '1',
      NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: PROPOSED_MOVE_QA_LOOPBACK_ORIGIN,
    },
  ];
  for (const values of rejected) {
    withEnv(values, () => {
      assert.throws(() => authCallbackUrl(), /MOVE_QA callback/);
      assert.throws(() => productionAuthRedirect('/my-move', poisonedRequest()), /MOVE_QA callback/);
    });
  }
});

test('preview isolation stays on its https origin when QA approval is off', () => {
  withEnv(
    {
      VERCEL_ENV: 'preview',
      NEXT_PUBLIC_SUPABASE_URL: ISOLATED_MOVE_BROWSER_SUPABASE_URL,
      NEXT_PUBLIC_MOVE_ISOLATED_AUTH_APPROVED: '1',
      NEXT_PUBLIC_MOVE_ISOLATED_AUTH_ORIGIN: 'https://move-preview.example.com',
      NEXT_PUBLIC_MOVE_QA_AUTH_ORIGIN: PROPOSED_MOVE_QA_LOOPBACK_ORIGIN,
    },
    () => {
      assert.equal(authCallbackUrl(), 'https://move-preview.example.com/auth/callback');
      assert.equal(approvedMoveQaAuthOrigin(), null);
    }
  );
});

test('development still uses the request origin only outside MOVE_QA', () => {
  withEnv({ NODE_ENV: 'development' }, () => {
    const request = new Request('http://localhost:3000/auth/callback');
    assert.equal(productionAuthRedirect('/my-move', request), 'http://localhost:3000/my-move');
    assert.equal(authCallbackUrl(), PRODUCTION_CALLBACK);
  });
  withEnv({ ...qa, NODE_ENV: 'development' }, () => {
    const request = new Request('http://localhost:3000/auth/callback', {
      headers: { 'x-forwarded-host': 'evil.example' },
    });
    assert.equal(productionAuthRedirect('/my-move', request), `${PROPOSED_MOVE_QA_LOOPBACK_ORIGIN}/my-move`);
  });
});

test('auth routes do not take their Move origin from forwarded headers', () => {
  const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const callback = read('app/auth/callback/route.ts');
  const confirm = read('app/auth/confirm/route.ts');
  const handoff = read('app/auth/network-handoff/route.ts');
  const mint = read('lib/network/sso-handoff.ts');
  assert.match(callback, /productionAuthRedirect\(/);
  assert.match(confirm, /productionAuthRedirect\(/);
  assert.match(handoff, /moveAuthSiteOrigin\(/);
  assert.doesNotMatch(handoff, /approvedIsolatedAuthOrigin\(\) \?\? HUB_ORIGINS\.move/);
  assert.match(mint, /redirectTo: moveAuthSiteOrigin\(\)/);
  assert.doesNotMatch(callback, /x-forwarded-host[\s\S]{0,80}PRODUCTION_SITE_ORIGIN/);
  assert.doesNotMatch(confirm, /x-forwarded-host/);
});
