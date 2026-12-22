import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  QUOTE_SPOTLIGHT_CAPTION,
  QUOTE_SPOTLIGHT_EXAMPLE_FLAG,
  QUOTE_SPOTLIGHT_EXAMPLE_LABEL,
} from './quote-spotlight-copy';

test('spotlight uses the approved B11 copy word for word', () => {
  assert.equal(QUOTE_SPOTLIGHT_EXAMPLE_LABEL, "Example flag. Not this company's result.");
  assert.equal(QUOTE_SPOTLIGHT_EXAMPLE_FLAG, 'USDOT number missing or incomplete on the estimate.');
  assert.equal(
    QUOTE_SPOTLIGHT_CAPTION,
    'This is a document check. Not a price oracle, not a scam verdict, and not legal advice.'
  );
});

test('the example flag is a real Quote Check flag', () => {
  const rules = readFileSync(new URL('../move-quote-check/rules.ts', import.meta.url), 'utf8');
  assert.ok(rules.includes(`title: '${QUOTE_SPOTLIGHT_EXAMPLE_FLAG.replace(/\.$/, '')}'`));
});
