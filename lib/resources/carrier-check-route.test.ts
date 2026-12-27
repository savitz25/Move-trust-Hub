import assert from 'node:assert/strict';
import test from 'node:test';
import { carrierCheckHref } from '@/lib/resources/carrier-check-route';
import { parseNameRequest } from '@/lib/move-ask/name';

test('carrier check sends names to Ask and numbers to Verify DOT', () => {
  assert.equal(carrierCheckHref(''), null);
  assert.equal(carrierCheckHref('   '), null);

  const allied = carrierCheckHref('allied van lines');
  assert.equal(allied, '/ask?q=is%20allied%20van%20lines%20a%20broker');
  const parsed = parseNameRequest('is allied van lines a broker');
  assert.equal(parsed?.name, 'allied van lines');
  assert.equal(parsed?.task, 'classification');

  assert.equal(carrierCheckHref('76235'), '/verify-dot?q=76235');
  assert.equal(carrierCheckHref('DOT 76235'), '/verify-dot?q=DOT%2076235');
  assert.equal(carrierCheckHref('MC 15735'), '/verify-dot?q=MC%2015735');
  assert.equal(carrierCheckHref('mc-15735'), '/verify-dot?q=MC%2015735');
  assert.equal(carrierCheckHref('USDOT 3365195'), '/verify-dot?q=DOT%203365195');
});
