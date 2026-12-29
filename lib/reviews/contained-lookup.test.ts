import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

let directoryCompany: { name: string; publicationState: string; usdotNumber: string } | null = null;

mock.module('@/lib/supabase/config', {
  namedExports: { isSupabaseAdminConfigured: () => true },
});
mock.module('@/lib/supabase/queries/companies', {
  namedExports: {
    getCompanyByCarrierFromDb: async () => directoryCompany,
    getCompanySlugById: async () => 'stevens-worldwide',
  },
});
mock.module('@/lib/reviews/companies', {
  namedExports: {
    findMovingCompanyByCarrier: async () => ({
      id: 'mc-1',
      slug: 'dot-72029',
      name: 'Stevens Worldwide Van Lines',
      dot_number: '72029',
      mc_number: null,
      address: 'Saginaw, MI',
      legacy_company_id: 'stevens',
      avg_rating: 4.2,
      approved_review_count: 3,
    }),
    findOrCreateMovingCompany: async () => {
      throw new Error('review lookup must not create a company');
    },
  },
});
mock.module('@/lib/verify-dot/fmcsa', {
  namedExports: {
    resolveCarrierPreview: async () => ({ preview: { legalName: 'Stevens Worldwide Van Lines', physicalAddress: 'Saginaw, MI' } }),
  },
});

const reviews = import('@/actions/reviews');

test('review lookup does not reveal a held directory company', async () => {
  directoryCompany = {
    name: 'Stevens Worldwide Van Lines',
    publicationState: 'PUBLISHABLE',
    usdotNumber: '72029',
  };
  const { lookupCarrierForReview } = await reviews;
  const result = await lookupCarrierForReview('72029');
  assert.equal(result.success, false);
  assert.equal(result.preview, undefined);
  assert.equal(JSON.stringify(result).includes('Stevens'), false);
  assert.match(result.error ?? '', /not available for a public review/);
});

test('review lookup does not reveal an unpublished directory company', async () => {
  directoryCompany = {
    name: 'Harbor Unpublished',
    publicationState: 'INGESTED',
    usdotNumber: '1002003',
  };
  const { lookupCarrierForReview } = await reviews;
  const result = await lookupCarrierForReview('1002003');
  assert.equal(result.success, false);
  assert.equal(result.preview, undefined);
  assert.equal(JSON.stringify(result).includes('Harbor'), false);
});
