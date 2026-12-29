import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isCompanyCatalogUnavailable, CompanyCatalogUnavailableError, seedDataEnabled } from './seed-data-mode';

describe('seed data mode', () => {
  it('is off unless explicitly enabled', () => {
    assert.equal(seedDataEnabled({} as unknown as NodeJS.ProcessEnv), false);
    assert.equal(seedDataEnabled({ NODE_ENV: 'development' } as unknown as NodeJS.ProcessEnv), false);
    assert.equal(seedDataEnabled({ MOVE_ENABLE_SEED_DATA: 'true' } as unknown as NodeJS.ProcessEnv), false);
  });

  it('is on for explicit local development and tests', () => {
    assert.equal(seedDataEnabled({ MOVE_ENABLE_SEED_DATA: '1', NODE_ENV: 'development' } as unknown as NodeJS.ProcessEnv), true);
    assert.equal(seedDataEnabled({ MOVE_ENABLE_SEED_DATA: '1', NODE_ENV: 'test' } as unknown as NodeJS.ProcessEnv), true);
    assert.equal(seedDataEnabled({ MOVE_ENABLE_SEED_DATA: '1' } as unknown as NodeJS.ProcessEnv), true);
  });

  it('can never be on in a Vercel deployment or a production build, even when the flag is set', () => {
    for (const env of [
      { MOVE_ENABLE_SEED_DATA: '1', VERCEL: '1' },
      { MOVE_ENABLE_SEED_DATA: '1', VERCEL_ENV: 'production' },
      { MOVE_ENABLE_SEED_DATA: '1', VERCEL_ENV: 'preview' },
      { MOVE_ENABLE_SEED_DATA: '1', NODE_ENV: 'production' },
    ]) {
      assert.equal(seedDataEnabled(env as unknown as unknown as NodeJS.ProcessEnv), false, JSON.stringify(env));
    }
  });

  it('marks catalog-unavailable errors by name', () => {
    assert.equal(isCompanyCatalogUnavailable(new CompanyCatalogUnavailableError('x')), true);
    assert.equal(isCompanyCatalogUnavailable(new Error('x')), false);
  });
});
