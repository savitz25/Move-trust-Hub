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
    assert.match(src, /\[data-ph-mask\]/);
    assert.match(src, /\.ph-no-capture/);
    assert.match(src, /isPosthogAdminPath\(window\.location\.pathname\)/);
    assert.doesNotMatch(src, /opt_out_capturing_by_default/);
  });

  it('admin screens do not initialize, capture, record, or identify', () => {
    const rootSrc = readFileSync(join(root, 'components/analytics/posthog-root.tsx'), 'utf8');
    const captureSrc = readFileSync(join(root, 'lib/analytics/posthog/capture.ts'), 'utf8');
    const browserSrc = readFileSync(join(root, 'lib/analytics/posthog/posthog-browser.ts'), 'utf8');
    assert.match(rootSrc, /isPosthogAdminPath/);
    assert.match(rootSrc, /stopSessionRecording/);
    assert.match(rootSrc, /startSessionRecording/);
    assert.match(rootSrc, /peekPosthogBrowser/);
    assert.match(captureSrc, /isPosthogAdminPath\(path\)/);
    assert.match(captureSrc, /isPosthogAdminPath\(window\.location\.pathname\)/);
    assert.match(browserSrc, /if \(isPosthogAdminPath\(window\.location\.pathname\)\) return null/);
  });

  it('displayed emails and private notes use the recording mask', () => {
    const files = [
      'components/save-my-move/my-move-dashboard.tsx',
      'components/my-move-plan/my-move-reports.tsx',
      'components/save-my-move/move-hq/settings-drawer.tsx',
      'components/save-my-move/my-move-create-password-form.tsx',
      'components/portal/portal-create-password-form.tsx',
      'app/(move)/portal/page.tsx',
      'app/(move)/portal/mfa/page.tsx',
      'app/(move)/portal/security/page.tsx',
      'components/my-move-plan/report-ready-step.tsx',
      'components/save-my-move/move-hq/mover-card.tsx',
    ];
    for (const file of files) {
      const src = readFileSync(join(root, file), 'utf8');
      assert.match(src, /ph-no-capture/);
      assert.match(src, /data-ph-mask/);
    }
  });

  it('email success toasts do not include the raw address', () => {
    const dashboard = readFileSync(join(root, 'components/save-my-move/my-move-dashboard.tsx'), 'utf8');
    const wizard = readFileSync(join(root, 'components/my-move-plan/my-move-plan-wizard.tsx'), 'utf8');
    assert.match(dashboard, /Sent to your email/);
    assert.doesNotMatch(dashboard, /Sent to \$\{/);
    assert.match(wizard, /Delivered to your email/);
    assert.doesNotMatch(wizard, /Delivered to \$\{/);
  });

  it('identity responses are not stored', () => {
    const src = readFileSync(join(root, 'app/api/analytics/identity/route.ts'), 'utf8');
    assert.match(src, /Cache-Control': 'no-store'/);
  });

  it('privacy policy names PostHog as analytics and session recording', () => {
    const src = readFileSync(join(root, 'app/(move)/(marketing)/privacy-policy/page.tsx'), 'utf8');
    assert.match(src, /PostHog/);
    assert.match(src, /session recording/);
    assert.match(src, /do not show a separate analytics popup/i);
    assert.match(src, /password fields is masked/);
    assert.match(src, /opaque account identifier, not an email or name, for analytics/);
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
