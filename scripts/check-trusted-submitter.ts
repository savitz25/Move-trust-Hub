/**
 * B4-MOVE-SUGGESTION-TRUST-FIX-001
 * Suggestion trust is session-only. Run: npx tsx scripts/check-trusted-submitter.ts
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

assert.equal(existsSync('lib/suggestions/trusted-emails.ts'), false, 'trusted-emails.ts must be removed');

const submitter = readFileSync('lib/suggestions/trusted-submitter.ts', 'utf8');
assert.match(submitter, /isAdminSession/);
assert.doesNotMatch(submitter, /isTrustedSubmitterEmail/);
assert.doesNotMatch(submitter, /admin_email/);

const rateLimit = readFileSync('lib/suggestions/rate-limit.ts', 'utf8');
assert.doesNotMatch(rateLimit, /isTrustedSubmitterEmail/);

const action = readFileSync('actions/suggest-company.ts', 'utf8');
assert.match(action, /resolveTrustedSubmitter\(\)/);
assert.doesNotMatch(action, /isTrustedSubmitterEmail/);

const modal = readFileSync('components/suggestions/suggest-company-modal.tsx', 'utf8');
assert.doesNotMatch(modal, /isTrustedSubmitterEmail/);
assert.doesNotMatch(modal, /trusted-emails/);

console.log('ok: suggestion trust is admin-session only');
