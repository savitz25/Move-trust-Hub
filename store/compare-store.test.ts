import assert from 'node:assert/strict';
import test from 'node:test';
import type { Company } from '@/types';
import { resolveCompareCompanies, toSnapshot } from '@/store/compare-store';

function company(partial: Partial<Company> & { slug: string }): Company {
  return partial as Company;
}

test('toSnapshot keeps public authority and badges and drops the raw FMCSA record', () => {
  const snap = toSnapshot(
    company({
      id: 'alpha',
      slug: 'alpha',
      name: 'Alpha Movers',
      interstateHhgAuthority: 'inactive',
      publicTypeBadges: [
        {
          id: 'local',
          label: 'Local',
          description: 'Local listing',
          variant: 'local',
        },
      ],
      fmcsaRaw: { ein: '12-3456789', phyStreet: '400 River Road' },
      ein: '12-3456789',
    })
  );
  assert.equal(snap.interstateHhgAuthority, 'inactive');
  assert.equal(snap.publicTypeBadges?.[0]?.label, 'Local');
  assert.equal('fmcsaRaw' in snap, false);
  assert.equal(JSON.stringify(snap).includes('12-3456789'), false);
  assert.equal(JSON.stringify(snap).includes('400 River Road'), false);
});

test('resolveCompareCompanies prefers a live row over a richer saved snapshot', () => {
  const live = company({
    id: 'alpha',
    slug: 'alpha',
    name: 'Live Alpha',
    reputationScore: 0,
    overallRating: 0,
    reviewCount: 0,
    usdotNumber: '',
    interstateHhgAuthority: 'inactive',
    publicTypeBadges: [
      {
        id: 'carrier',
        label: 'Inactive carrier',
        description: 'Inactive',
        variant: 'carrier',
      },
    ],
  });
  const saved = toSnapshot(
    company({
      id: 'alpha',
      slug: 'alpha',
      name: 'Saved Alpha',
      reputationScore: 90,
      overallRating: 5,
      reviewCount: 40,
      usdotNumber: '1234567',
      isVerified: true,
      interstateHhgAuthority: 'current',
    })
  );
  const resolved = resolveCompareCompanies(['alpha'], [live], { alpha: saved });
  assert.equal(resolved[0]?.name, 'Live Alpha');
  assert.equal(resolved[0]?.interstateHhgAuthority, 'inactive');
  assert.equal(resolved[0]?.publicTypeBadges?.[0]?.label, 'Inactive carrier');
});

test('the first live row wins and a snapshot is only the fallback', () => {
  const api = company({
    slug: 'alpha',
    name: 'API Alpha',
    interstateHhgAuthority: 'inactive',
  });
  const opening = company({
    slug: 'alpha',
    name: 'Opening Alpha',
    reputationScore: 80,
    interstateHhgAuthority: 'current',
  });
  const saved = toSnapshot(
    company({
      slug: 'beta',
      name: 'Saved Beta',
      interstateHhgAuthority: 'broker_record',
      publicTypeBadges: [
        { id: 'broker', label: 'Broker', description: 'Broker', variant: 'broker' },
      ],
    })
  );
  const resolved = resolveCompareCompanies(['alpha', 'beta', 'gamma'], [api, opening], {
    beta: saved,
  });
  assert.equal(resolved[0]?.name, 'API Alpha');
  assert.equal(resolved[0]?.interstateHhgAuthority, 'inactive');
  assert.equal(resolved[1]?.name, 'Saved Beta');
  assert.equal(resolved[1]?.interstateHhgAuthority, 'broker_record');
  assert.equal(resolved[1]?.publicTypeBadges?.[0]?.label, 'Broker');
  assert.equal(resolved[2]?.id, 'placeholder:gamma');
});

test('a successful live response does not restore an omitted or held record', () => {
  const omitted = toSnapshot(
    company({ slug: 'omitted', name: 'Omitted Snapshot', usdotNumber: '1111111' })
  );
  const held = toSnapshot(
    company({ slug: 'held', name: 'Held Snapshot', usdotNumber: '72029' })
  );
  const kept = company({
    slug: 'kept',
    name: 'Kept Live',
    usdotNumber: '3333333',
    publicationState: 'PUBLISHABLE',
  });
  const resolved = resolveCompareCompanies(
    ['omitted', 'held', 'kept', 'held-live'],
    [
      kept,
      company({
        slug: 'held-live',
        name: 'Held Live',
        usdotNumber: '173472',
        publicationState: 'PUBLISHABLE',
      }),
    ],
    { omitted, held },
    { successfulLiveSlugs: ['kept'] }
  );
  assert.deepEqual(
    resolved.map((row) => row.slug),
    ['kept']
  );
  assert.equal(
    resolveCompareCompanies(['omitted'], [kept], { omitted }, { successfulLiveSlugs: [] }).length,
    0
  );
});

test('an identity hold is not restored when the live request failed', () => {
  const held = toSnapshot(
    company({ slug: 'held', name: 'Held Snapshot', usdotNumber: '2861433' })
  );
  const saved = toSnapshot(
    company({ slug: 'alpha', name: 'Saved Alpha', usdotNumber: '1111111' })
  );
  assert.equal(resolveCompareCompanies(['held'], [], { held }).length, 0);
  assert.equal(resolveCompareCompanies(['alpha'], [], { alpha: saved })[0]?.name, 'Saved Alpha');
});
