import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET, POST } from './route';

test('GET /api/refresh/bbb is gone and does not ingest', async () => {
  const res = await GET();
  assert.equal(res.status, 410);
  const body = (await res.json()) as { disabled?: boolean; ok?: boolean };
  assert.equal(body.disabled, true);
  assert.equal(body.ok, false);
});

test('POST /api/refresh/bbb is gone and does not ingest', async () => {
  const res = await POST();
  assert.equal(res.status, 410);
  const body = (await res.json()) as { disabled?: boolean };
  assert.equal(body.disabled, true);
});
