'use client';

import type { PostHog } from 'posthog-js';
import {
  analyticsEnvironment,
  isPosthogAdminPath,
  posthogHost,
  posthogProjectToken,
  shouldEnablePosthog,
} from './environment';
import { createPosthogClientGate } from './posthog-gate';
import { sanitizeCaptureResult } from './privacy';
import { TRUSTHUB_HUB } from './events';

function sanitizeEvent<T extends { event?: string; properties?: Record<string, unknown> } | null>(event: T): T {
  return sanitizeCaptureResult(event);
}

/**
 * Early-phase collection. No consent popup and no survey popup.
 * Page views are sent by PosthogPageviews on App Router pathname changes,
 * so capture_pageview stays false and URLs are sanitized once.
 * Session recording stays on. maskAllInputs covers typed fields. Password,
 * file, and hidden inputs are blocked because maskAllInputs does not cover
 * file and hidden values.
 */
export const POSTHOG_INIT_CONFIG = {
  person_profiles: 'identified_only',
  capture_pageview: false,
  capture_pageleave: true,
  persistence: 'localStorage+cookie',
  autocapture: true,
  disable_session_recording: false,
  disable_surveys: true,
  session_recording: {
    maskAllInputs: true,
    maskInputOptions: {
      password: true,
      email: true,
      text: true,
      tel: true,
      search: true,
      number: true,
      url: true,
      textarea: true,
    },
    maskTextSelector:
      'input, textarea, [contenteditable], [data-ph-mask], .ph-no-capture, .myth-form, .myth-auth-card, form[action="/portal"], form[action*="claim"], form[action*="my-move"]',
    blockSelector: 'input[type="password"], input[type="file"], input[type="hidden"]',
  },
} as const;

async function loadPosthog(): Promise<PostHog | null> {
  const posthog = (await import('posthog-js')).default;
  posthog.init(posthogProjectToken(), {
    ...POSTHOG_INIT_CONFIG,
    api_host: posthogHost(),
    before_send: (event) => {
      if (typeof window !== 'undefined' && isPosthogAdminPath(window.location.pathname)) return null;
      return sanitizeEvent(event);
    },
    loaded: (instance) => {
      instance.register({
        hub: TRUSTHUB_HUB,
        environment: analyticsEnvironment(),
      });
      if (isPosthogAdminPath(window.location.pathname)) instance.stopSessionRecording();
    },
  });
  return posthog;
}

const gate = createPosthogClientGate<PostHog>(loadPosthog);

/** Already loaded client, if any. Does not initialize PostHog. */
export function peekPosthogBrowser(): PostHog | null {
  if (typeof window === 'undefined') return null;
  return gate.peek();
}

export async function getPosthogBrowser(): Promise<PostHog | null> {
  if (typeof window === 'undefined') return null;
  if (!shouldEnablePosthog()) return null;
  if (isPosthogAdminPath(window.location.pathname)) return null;
  return gate.get();
}
