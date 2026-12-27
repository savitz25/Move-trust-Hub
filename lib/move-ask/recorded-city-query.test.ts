import assert from 'node:assert/strict';
import test from 'node:test';
import { executeMoveRequest } from '@/lib/move-ask/execute';
import { fixtureFetch, publishedIdentity } from '@/lib/move-ask/r1-fixtures';
import { CANONICAL_SUPABASE_URL } from '@/lib/supabase/canonical-project';

function row(partial: Record<string, unknown>) {
  return {
    ...publishedIdentity,
    entity_type: 'CARRIER',
    publication_state: 'INDEXABLE',
    ...partial,
  };
}

const rows = [
  row({ id: 'arrow', slug: 'arrow-moving-solutions', name: 'Arrow Moving Solutions', fmcsa_legal_name: 'Arrow Moving Solutions', headquarters: 'FT LAUDERDALE, FL', usdot_number: '3365195', mc_number: '100001' }),
  row({ id: 'dean', slug: 'dean-delivers-llc', name: 'Dean Delivers LLC', fmcsa_legal_name: 'Dean Delivers LLC', headquarters: 'FORT LAUDERDALE, FL', usdot_number: '2000001', mc_number: '100002' }),
  row({ id: 'miami', slug: 'miami-only', name: 'Miami Only Movers', fmcsa_legal_name: 'Miami Only Movers', headquarters: 'MIAMI, FL', usdot_number: '2000002', mc_number: '100003' }),
  row({ id: 'hall', slug: 'hall-brothers', name: 'Hall Brothers Moving Company LLC', fmcsa_legal_name: 'Hall Brothers Moving Company LLC', headquarters: 'SAINT PETERSBURG, FL', usdot_number: '2000003', mc_number: '100004' }),
  row({ id: 'avenor', slug: 'avenor-corp', name: 'Avenor CORP', fmcsa_legal_name: 'Avenor CORP', headquarters: 'ST PETERSBURG, FL', usdot_number: '2000004', mc_number: '100005' }),
  row({ id: 'citywide', slug: 'city-wide', name: 'City Wide Self-storage LLC', fmcsa_legal_name: 'City Wide Self-storage LLC', headquarters: 'ST. PETERSBURG, FL', usdot_number: '2000005', mc_number: '100006' }),
  row({ id: 'myers', slug: 'fort-myers-mover', name: 'Fort Myers Mover', fmcsa_legal_name: 'Fort Myers Mover', headquarters: 'FORT MYERS, FL', usdot_number: '2000006', mc_number: '100007' }),
  row({ id: 'tampa', slug: 'tampa-only', name: 'Tampa Only Movers', fmcsa_legal_name: 'Tampa Only Movers', headquarters: 'TAMPA, FL', usdot_number: '2000007', mc_number: '100008' }),
];

async function ask(q: string) {
  return executeMoveRequest({ q });
}

test('folded headquarters spellings survive the real city query instead of failing closed', async () => {
  const prev = globalThis.fetch;
  const oldKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = CANONICAL_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'fixture-only';
  globalThis.fetch = fixtureFetch(rows).fetcher;
  try {
    const fort = await ask('movers in fort lauderdale');
    const ft = await ask('movers in ft lauderdale');
    assert.notEqual(fort.terminalState, 'UNAVAILABLE', 'fort lauderdale');
    assert.notEqual(ft.terminalState, 'UNAVAILABLE', 'ft lauderdale');
    const fortNames = fort.results.map((item) => item.displayName);
    const ftNames = ft.results.map((item) => item.displayName);
    assert.deepEqual(ftNames, fortNames);
    assert.deepEqual(fortNames, ['Arrow Moving Solutions', 'Dean Delivers LLC']);
    assert.match(JSON.stringify(fort.results), /FT LAUDERDALE/);
    assert.match(JSON.stringify(fort.results), /FORT LAUDERDALE/);
    assert.doesNotMatch(JSON.stringify(fort.results), /Miami Only/);

    const spellings = await Promise.all([
      ask('movers in st. petersburg'),
      ask('movers in saint petersburg'),
      ask('movers in st petersburg'),
    ]);
    const lists = spellings.map((result) => result.results.map((item) => item.displayName));
    for (const result of spellings) assert.notEqual(result.terminalState, 'UNAVAILABLE');
    assert.deepEqual(lists[1], lists[0]);
    assert.deepEqual(lists[2], lists[0]);
    assert.deepEqual(lists[0], ['Avenor CORP', 'City Wide Self-storage LLC', 'Hall Brothers Moving Company LLC']);
    assert.match(JSON.stringify(spellings[0]!.results), /SAINT PETERSBURG/);
    assert.match(JSON.stringify(spellings[0]!.results), /ST PETERSBURG/);
    assert.match(JSON.stringify(spellings[0]!.results), /ST\. PETERSBURG/);
    assert.doesNotMatch(JSON.stringify(spellings[0]!.results), /Tampa Only/);

    const myers = await ask('movers in fort myers');
    assert.notEqual(myers.terminalState, 'UNAVAILABLE');
    assert.deepEqual(myers.results.map((item) => item.displayName), ['Fort Myers Mover']);

    const louis = await ask('movers in st. louis');
    const saintLouis = await ask('movers in saint louis');
    assert.notEqual(louis.terminalState, 'UNAVAILABLE');
    assert.notEqual(saintLouis.terminalState, 'UNAVAILABLE');
    assert.equal(louis.results.length, 0);
    assert.equal(saintLouis.results.length, 0);
  } finally {
    globalThis.fetch = prev;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = oldKey;
    process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl;
  }
});
