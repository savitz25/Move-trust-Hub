import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildTrustHubNetworkSchema, buildInsuranceStandaloneRootSchema } from '@/lib/hub/schemas';
import {
  buildAboutPageSchemaGraph,
  buildCalculatorSchemaGraph,
  buildHomepageSchemaGraph,
} from '@/lib/seo/schemas';
import { hasAnySearchParam } from '@/lib/seo/search-params';

function organizationNodes(value: unknown): number {
  let count = 0;
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const record = node as Record<string, unknown>;
    const type = record['@type'];
    const types = Array.isArray(type) ? type : [type];
    if (types.includes('Organization')) count += 1;
    Object.values(record).forEach(walk);
  };
  walk(value);
  return count;
}

test('Move root schema emits one Organization', () => {
  assert.equal(organizationNodes(buildTrustHubNetworkSchema()), 1);
});

test('insurance root schema emits one Organization', () => {
  assert.equal(organizationNodes(buildInsuranceStandaloneRootSchema()), 1);
});

test('page graphs reference the root organization instead of repeating it', () => {
  assert.equal(organizationNodes(buildHomepageSchemaGraph()), 0);
  assert.equal(organizationNodes(buildAboutPageSchemaGraph()), 0);
  assert.equal(organizationNodes(buildCalculatorSchemaGraph()), 0);
});

test('any present search parameter is treated as a parameterized URL', () => {
  assert.equal(hasAnySearchParam(undefined), false);
  assert.equal(hasAnySearchParam({}), false);
  assert.equal(hasAnySearchParam({ status: undefined }), false);
  assert.equal(hasAnySearchParam({ status: '' }), true);
  assert.equal(hasAnySearchParam({ status: 'active' }), true);
  assert.equal(hasAnySearchParam({ source: 'directory' }), true);
  assert.equal(hasAnySearchParam({ toZip: '80202' }), true);
});
