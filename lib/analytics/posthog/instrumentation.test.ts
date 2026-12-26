import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('Move PostHog instrumentation surfaces', () => {
  it('profile_viewed fires on the company profile surface', () => {
    const src = readFileSync(join(root, 'app/(move)/companies/[slug]/page.tsx'), 'utf8');
    assert.match(src, /ProfileViewed/);
    assert.match(src, /profileType="moving_company"/);
    assert.doesNotMatch(src, /ProfileViewed[^>]*usdot/);
  });

  it('search form submits search_submitted without using the raw query', () => {
    const src = readFileSync(join(root, 'components/specialist-search/SpecialistSearchShell.tsx'), 'utf8');
    assert.match(src, /captureSearchSubmitted\('ask_form'\)/);
    assert.doesNotMatch(src, /captureSearchSubmitted\([^)]*query/);
  });

  it('search results emit search_results_returned', () => {
    const src = readFileSync(join(root, 'components/specialist-search/SearchAnalytics.tsx'), 'utf8');
    assert.match(src, /captureSearchResultsReturned/);
  });

  it('init collects clicks and masked session recordings without a popup', () => {
    const src = readFileSync(join(root, 'lib/analytics/posthog/posthog-browser.ts'), 'utf8');
    assert.match(src, /autocapture: true/);
    assert.match(src, /capture_pageview: false/);
    assert.match(src, /disable_session_recording: false/);
    assert.match(src, /disable_surveys: true/);
    assert.match(src, /maskAllInputs: true/);
    assert.match(src, /password: true/);
    assert.match(src, /email: true/);
    assert.match(src, /text: true/);
    assert.match(src, /tel: true/);
    assert.match(src, /input\[type="password"\]/);
    assert.doesNotMatch(src, /opt_out_capturing_by_default/);
  });

  it('privacy policy names PostHog as analytics and session recording', () => {
    const src = readFileSync(join(root, 'app/(move)/(marketing)/privacy-policy/page.tsx'), 'utf8');
    assert.match(src, /PostHog/);
    assert.match(src, /session recording/);
    assert.match(src, /do not show a separate analytics popup/i);
    assert.match(src, /password fields is masked/);
  });

  it('page views follow App Router navigations without a consent popup', () => {
    const src = readFileSync(join(root, 'components/analytics/posthog-root.tsx'), 'utf8');
    assert.match(src, /usePathname/);
    assert.match(src, /captureSanitizedPageview/);
    assert.match(src, /syncPosthogIdentity/);
    assert.doesNotMatch(src, /consent/i);
    assert.doesNotMatch(src, /opt_out_capturing_by_default/);
  });

  it('quote check and compare events are mirrored into PostHog', () => {
    const src = readFileSync(join(root, 'components/ga-events.tsx'), 'utf8');
    assert.match(src, /isMirroredProductEvent/);
    assert.match(src, /captureTrustEvent/);
  });

  it('does not emit Ask specialist_handoff_started on Move', () => {
    const src = readFileSync(join(root, 'lib/analytics/posthog/events.ts'), 'utf8');
    assert.doesNotMatch(src, /SPECIALIST_HANDOFF_STARTED/);
  });

  it('Move My TrustHub Save emits the canonical intent and confirmed outcome without identifiers', () => {
    const events = readFileSync(join(root, 'lib/analytics/posthog/events.ts'), 'utf8');
    const beacons = readFileSync(join(root, 'components/analytics/posthog-beacons.tsx'), 'utf8');
    const button = readFileSync(join(root, 'components/save-my-move/save-mover-button.tsx'), 'utf8');
    assert.match(events, /PROFILE_SAVE_INTENT: 'profile_save_intent'/);
    assert.match(events, /PROFILE_SAVED: 'profile_saved'/);
    assert.match(events, /PROFILE_SAVE_FAILED: 'profile_save_failed'/);
    assert.match(beacons, /captureMyTrustHubSaveIntent[\s\S]*TRUSTHUB_EVENTS\.PROFILE_SAVE_INTENT/);
    assert.match(beacons, /captureMyTrustHubSaveConfirmed[\s\S]*TRUSTHUB_EVENTS\.PROFILE_SAVED/);
    assert.match(beacons, /captureMyTrustHubSaveFailed[\s\S]*TRUSTHUB_EVENTS\.PROFILE_SAVE_FAILED/);
    assert.match(beacons, /action_source: 'specialist_handoff'/);
    assert.match(beacons, /specialist_hub: 'move'/);
    assert.match(beacons, /failureReason: 'unable' \| 'handoff_unavailable'/);
    assert.doesNotMatch(beacons, /companySlug|companyName|usdot|accountId|email/);
    assert.match(button, /captureMyTrustHubSaveIntent\(\)/);
    assert.match(button, /copy === 'account_saved'[\s\S]*captureMyTrustHubSaveConfirmed\(\)/);
    assert.match(button, /captureMyTrustHubSaveFailed\('unable'\)/);
  });
});
