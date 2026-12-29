import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import Module from 'node:module';
import { afterEach, test } from 'node:test';

type Loader = { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
const loader = Module as unknown as Loader;
const original = loader._load;

function loadSubmitter(isAdmin: boolean) {
  loader._load = function (request, parent, isMain) {
    if (request === '@/lib/admin/auth') {
      return { isAdminSession: async () => isAdmin };
    }
    return original.call(this, request, parent, isMain);
  };
  const path = require.resolve('./trusted-submitter');
  delete require.cache[path];
  return require(path) as typeof import('./trusted-submitter');
}

afterEach(() => {
  loader._load = original;
});

test('a typed admin email without an admin session takes the moderated path', async () => {
  const { isTrustedCompanySubmitter, resolveTrustedSubmitter } = loadSubmitter(false);
  assert.equal(await isTrustedCompanySubmitter(), false);
  assert.deepEqual(await resolveTrustedSubmitter(), { trusted: false, reason: null });
});

test('a verified admin session is trusted', async () => {
  const { isTrustedCompanySubmitter, resolveTrustedSubmitter } = loadSubmitter(true);
  assert.equal(await isTrustedCompanySubmitter(), true);
  assert.deepEqual(await resolveTrustedSubmitter(), {
    trusted: true,
    reason: 'admin_session',
  });
});

test('suggestion trust has no email-based path and no hard-coded trusted addresses', () => {
  assert.equal(existsSync('lib/suggestions/trusted-emails.ts'), false);

  const submitter = readFileSync('lib/suggestions/trusted-submitter.ts', 'utf8');
  assert.match(submitter, /isAdminSession/);
  assert.doesNotMatch(submitter, /isTrustedSubmitterEmail/);
  assert.doesNotMatch(submitter, /admin_email/);
  assert.doesNotMatch(submitter, /info@movetrusthub\.com/);

  const rateLimit = readFileSync('lib/suggestions/rate-limit.ts', 'utf8');
  assert.doesNotMatch(rateLimit, /isTrustedSubmitterEmail/);
  assert.doesNotMatch(rateLimit, /trusted-emails/);
  assert.match(rateLimit, /params\.bypass/);

  const action = readFileSync('actions/suggest-company.ts', 'utf8');
  assert.match(action, /resolveTrustedSubmitter\(\)/);
  assert.doesNotMatch(action, /resolveTrustedSubmitter\(submitterEmail\)/);
  assert.doesNotMatch(action, /admin_email/);
  assert.doesNotMatch(action, /isTrustedSubmitterEmail/);

  const modal = readFileSync('components/suggestions/suggest-company-modal.tsx', 'utf8');
  assert.doesNotMatch(modal, /isTrustedSubmitterEmail/);
  assert.doesNotMatch(modal, /trusted-emails/);
  assert.doesNotMatch(modal, /PRIMARY_ADMIN_ONBOARDING_EMAIL/);
  assert.match(modal, /isTrustedSubmitter \?/);
});
