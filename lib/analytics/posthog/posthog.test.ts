import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  analyticsEnvironment,
  isPosthogAdminPath,
  posthogHonorsPrivacySignals,
  posthogProjectToken,
  privacySignalBlocksPosthog,
  shouldEnablePosthog,
} from './environment.ts';
import { createPosthogClientGate } from './posthog-gate.ts';
import {
  analyticsDistinctId,
  sanitizeCaptureResult,
  stripForbiddenProperties,
} from './privacy.ts';
import { isMirroredProductEvent, TRUSTHUB_HUB } from './events.ts';
import { captureSanitizedPageview, captureTrustEvent, syncPosthogIdentity } from './capture.ts';

describe('Move PostHog contract', () => {
  it('uses hub = move', () => {
    assert.equal(TRUSTHUB_HUB, 'move');
  });

  it('environment logic never assumes production', () => {
    const previousPublic = process.env.NEXT_PUBLIC_VERCEL_ENV;
    delete process.env.NEXT_PUBLIC_VERCEL_ENV;
    delete process.env.VERCEL_ENV;
    assert.equal(analyticsEnvironment(), 'development');
    process.env.NEXT_PUBLIC_VERCEL_ENV = 'preview';
    assert.equal(analyticsEnvironment(), 'preview');
    process.env.NEXT_PUBLIC_VERCEL_ENV = 'production';
    assert.equal(analyticsEnvironment(), 'production');
    if (previousPublic === undefined) delete process.env.NEXT_PUBLIC_VERCEL_ENV;
    else process.env.NEXT_PUBLIC_VERCEL_ENV = previousPublic;
  });

  it('production gate stays off without production env and token/host', () => {
    const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
    const legacy = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
    const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;
    const vercel = process.env.NEXT_PUBLIC_VERCEL_ENV;
    const signals = process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS;
    process.env.NEXT_PUBLIC_VERCEL_ENV = 'preview';
    process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_test';
    process.env.NEXT_PUBLIC_POSTHOG_HOST = 'https://us.i.posthog.com';
    assert.equal(shouldEnablePosthog(), false);
    process.env.NEXT_PUBLIC_VERCEL_ENV = 'production';
    delete process.env.NEXT_PUBLIC_POSTHOG_KEY;
    delete process.env.NEXT_PUBLIC_POSTHOG_HOST;
    assert.equal(shouldEnablePosthog(), false);
    assert.equal(posthogProjectToken(), '');
    process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN = 'phc_legacy';
    process.env.NEXT_PUBLIC_POSTHOG_HOST = 'https://us.i.posthog.com';
    assert.equal(shouldEnablePosthog(), false);
    process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_test';
    delete process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS;
    assert.equal(shouldEnablePosthog(), true);
    if (key === undefined) delete process.env.NEXT_PUBLIC_POSTHOG_KEY;
    else process.env.NEXT_PUBLIC_POSTHOG_KEY = key;
    if (legacy === undefined) delete process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
    else process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN = legacy;
    if (host === undefined) delete process.env.NEXT_PUBLIC_POSTHOG_HOST;
    else process.env.NEXT_PUBLIC_POSTHOG_HOST = host;
    if (vercel === undefined) delete process.env.NEXT_PUBLIC_VERCEL_ENV;
    else process.env.NEXT_PUBLIC_VERCEL_ENV = vercel;
    if (signals === undefined) delete process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS;
    else process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS = signals;
  });

  it('unset token is a no-op and does not throw', () => {
    const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
    const vercel = process.env.NEXT_PUBLIC_VERCEL_ENV;
    delete process.env.NEXT_PUBLIC_POSTHOG_KEY;
    process.env.NEXT_PUBLIC_VERCEL_ENV = 'production';
    assert.equal(posthogProjectToken(), '');
    assert.equal(shouldEnablePosthog(), false);
    assert.doesNotThrow(() => captureTrustEvent('search_submitted', { surface: 'ask_form' }));
    if (key === undefined) delete process.env.NEXT_PUBLIC_POSTHOG_KEY;
    else process.env.NEXT_PUBLIC_POSTHOG_KEY = key;
    if (vercel === undefined) delete process.env.NEXT_PUBLIC_VERCEL_ENV;
    else process.env.NEXT_PUBLIC_VERCEL_ENV = vercel;
  });

  it('GPC and DNT are ignored unless the Founder sets honor', () => {
    const signals = process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS;
    delete process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS;
    assert.equal(posthogHonorsPrivacySignals(), false);
    assert.equal(privacySignalBlocksPosthog({ gpc: true, dnt: '1' }), false);
    process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS = 'honor ';
    assert.equal(posthogHonorsPrivacySignals(), false);
    process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS = 'honor';
    assert.equal(privacySignalBlocksPosthog({ gpc: true, dnt: null }), true);
    assert.equal(privacySignalBlocksPosthog({ gpc: false, dnt: '1' }), true);
    assert.equal(privacySignalBlocksPosthog({ gpc: false, dnt: 'yes' }), true);
    assert.equal(privacySignalBlocksPosthog({ gpc: false, dnt: '0' }), false);
    if (signals === undefined) delete process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS;
    else process.env.NEXT_PUBLIC_POSTHOG_PRIVACY_SIGNALS = signals;
  });

  it('sign-in identifies the account id only, and sign-out resets an identified person', () => {
    const accountId = '11111111-1111-4111-8111-111111111111';
    const calls: string[] = [];
    let identified = false;
    const client = {
      identify(id: string, props?: Record<string, string>) {
        identified = true;
        calls.push(`identify:${id}:${JSON.stringify(props)}`);
      },
      reset() {
        identified = false;
        calls.push('reset');
      },
      _isIdentified() {
        return identified;
      },
    };
    assert.equal(syncPosthogIdentity(client, accountId), 'identified');
    assert.deepEqual(calls, [`identify:${accountId}:${JSON.stringify({ hub: 'move' })}`]);
    assert.equal(syncPosthogIdentity(client, null), 'reset');
    assert.deepEqual(calls, [`identify:${accountId}:${JSON.stringify({ hub: 'move' })}`, 'reset']);
    assert.equal(syncPosthogIdentity(client, null), 'skipped');
    assert.equal(syncPosthogIdentity(client, 'person@example.com'), 'skipped');
    assert.equal(analyticsDistinctId('person@example.com'), null);
    assert.equal(analyticsDistinctId(accountId), accountId);
  });

  it('admin paths are excluded and other paths are not', () => {
    assert.equal(isPosthogAdminPath('/admin'), true);
    assert.equal(isPosthogAdminPath('/admin/'), true);
    assert.equal(isPosthogAdminPath('/admin/users'), true);
    assert.equal(isPosthogAdminPath('/admin?tab=1'), true);
    assert.equal(isPosthogAdminPath('/administrator'), false);
    assert.equal(isPosthogAdminPath('/my-move'), false);
    assert.equal(isPosthogAdminPath('/'), false);
    assert.equal(isPosthogAdminPath(null), false);
    assert.doesNotThrow(() => captureSanitizedPageview('/admin/users'));
    assert.doesNotThrow(() => captureTrustEvent('search_submitted', { surface: 'ask_form' }));
  });

  it('quote check and compare stay on the PostHog product list', () => {
    assert.equal(isMirroredProductEvent('move_quote_check_start'), true);
    assert.equal(isMirroredProductEvent('move_quote_check_compare_report'), true);
    assert.equal(isMirroredProductEvent('compare_session_multi'), true);
    assert.equal(isMirroredProductEvent('search_submitted'), false);
  });

  it('reserved PostHog properties survive privacy sanitization', () => {
    const event = sanitizeCaptureResult({
      event: '$pageview',
      properties: {
        token: 'phc_live',
        distinct_id: 'abc',
        query: 'USDOT 3244649',
        $current_url: 'https://www.movetrusthub.com/ask?q=secret',
        $pathname: '/ask',
      },
    });
    assert.equal(event?.properties?.token, 'phc_live');
    assert.equal(event?.properties?.distinct_id, 'abc');
    assert.equal(event?.properties?.query, undefined);
    assert.equal(event?.properties?.$current_url, 'https://www.movetrusthub.com/ask');
    assert.equal(event?.properties?.$title, 'Move Trust Hub');
  });

  it('forbidden consumer properties are removed', () => {
    const cleaned = stripForbiddenProperties({
      hub: 'move',
      query: 'Find USDOT 3244649',
      usdot: '3244649',
      email: 'a@b.c',
      result_count: 3,
      success: true,
    });
    assert.deepEqual(cleaned, { hub: 'move', result_count: 3, success: true });
  });

  it('search events fire without raw search text', () => {
    const props = stripForbiddenProperties({
      hub: 'move',
      environment: 'production',
      surface: 'ask_form',
      capability: 'IDENTITY',
      q: 'USDOT 3244649',
      query: 'USDOT 3244649',
      success: true,
    });
    assert.equal(props.q, undefined);
    assert.equal(props.query, undefined);
    assert.equal(props.capability, 'IDENTITY');
    assert.equal(props.hub, 'move');
  });

  it('concurrent init callers share one client', async () => {
    let loads = 0;
    const gate = createPosthogClientGate(async () => {
      loads += 1;
      await new Promise((r) => setTimeout(r, 20));
      return { id: 'sdk' };
    });
    assert.equal(gate.peek(), null);
    const [a, b, c] = await Promise.all([gate.get(), gate.get(), gate.get()]);
    assert.equal(a, b);
    assert.equal(b, c);
    assert.equal(loads, 1);
    assert.equal(gate.peek(), a);
  });

  it('analytics failure is non-fatal', () => {
    assert.doesNotThrow(() =>
      captureTrustEvent('search_submitted', { query: 'secret', email: 'a@b.c' }),
    );
  });
});
