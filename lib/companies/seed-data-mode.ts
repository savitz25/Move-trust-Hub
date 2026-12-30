/**
 * The bundled seed companies (data/seed-companies.ts and friends) are sample records with
 * made-up ratings, review counts and complaint counts. They may stand in for the live
 * catalog only when a developer or a test asks for them explicitly:
 *
 *   MOVE_ENABLE_SEED_DATA=1, outside Vercel, and NODE_ENV is not "production".
 *
 * A missing or broken database configuration never turns them on. Production and preview
 * deployments always set VERCEL, so they can never serve seed companies.
 */
export function seedDataEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.MOVE_ENABLE_SEED_DATA !== '1') return false;
  if (env.VERCEL || env.VERCEL_ENV) return false;
  return env.NODE_ENV !== 'production';
}

/** The live company catalog could not be read, and seed data is not enabled. */
export class CompanyCatalogUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CompanyCatalogUnavailableError';
  }
}

export function isCompanyCatalogUnavailable(error: unknown): boolean {
  return error instanceof Error && error.name === 'CompanyCatalogUnavailableError';
}

/** Shown wherever the company list would appear while it cannot be read. */
export const CATALOG_UNAVAILABLE_MESSAGE =
  'The mover list is temporarily unavailable. Please try again in a few minutes.';
