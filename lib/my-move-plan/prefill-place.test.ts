import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PlaceSearchHit } from '@/lib/geo/us-place-types';
import {
  continueBlockedReason,
  exactCityHit,
  inspectPrefillPlace,
  resolvePrefillPlace,
  statePlaceFromText,
} from './prefill-place';

const hit = (city: string, stateCode: string, stateName: string): PlaceSearchHit => ({
  city,
  stateCode,
  stateSlug: stateName.toLowerCase().replace(/ /g, '-'),
  stateName,
  label: `${city}, ${stateCode}`,
  countySlug: null,
  countyName: null,
  priority: 1,
  score: 1,
});

test('state names and codes become whole-state places', () => {
  const nj = statePlaceFromText('New Jersey');
  assert.equal(nj?.label, 'New Jersey');
  assert.equal(nj?.stateCode, 'NJ');
  assert.equal(nj?.stateSlug, 'new-jersey');
  assert.equal(nj?.moversHref, '/local-movers/new-jersey');
  assert.equal(nj?.zip, null);
  assert.equal(statePlaceFromText('florida')?.stateCode, 'FL');
  assert.equal(statePlaceFromText('FL')?.label, 'Florida');
  assert.equal(statePlaceFromText('the state of New York')?.stateCode, 'NY');
  assert.equal(statePlaceFromText('District of Columbia')?.stateSlug, 'district-of-columbia');
  assert.equal(statePlaceFromText('Jersey'), null);
  assert.equal(statePlaceFromText('Boca Raton'), null);
});

test('only an exact city match is confirmed', () => {
  const hits = [hit('Boca Raton', 'FL', 'Florida'), hit('Raton', 'NM', 'New Mexico')];
  assert.equal(exactCityHit('Boca Raton', hits)?.label, 'Boca Raton, FL');
  assert.equal(exactCityHit('Boca Raton, FL', hits)?.label, 'Boca Raton, FL');
  assert.equal(exactCityHit('boca raton, florida', hits)?.label, 'Boca Raton, FL');
  assert.equal(exactCityHit('Boca', hits), null);
  // Same city name in two states is ambiguous without a state.
  const two = [hit('Portland', 'OR', 'Oregon'), hit('Portland', 'ME', 'Maine')];
  assert.equal(exactCityHit('Portland', two), null);
  assert.equal(exactCityHit('Portland, ME', two)?.stateCode, 'ME');
});

test('resolver confirms states offline and cities through the place APIs', async () => {
  const calls: string[] = [];
  const fakeFetch = async (url: string) => {
    calls.push(url);
    if (url.startsWith('/api/place-search')) {
      return { ok: true, json: async () => ({ results: [hit('Austin', 'TX', 'Texas')] }) };
    }
    return {
      ok: true,
      json: async () => ({
        city: 'Austin', stateCode: 'TX', stateSlug: 'texas', stateName: 'Texas', label: 'Austin, TX',
        countySlug: 'travis', countyName: 'Travis', moversHref: '/local-movers/texas/travis', zip: '78701',
        lat: null, lng: null, method: 'index',
      }),
    };
  };
  assert.equal((await resolvePrefillPlace('New Jersey', fakeFetch))?.stateCode, 'NJ');
  assert.equal(calls.length, 0);
  const austin = await resolvePrefillPlace('Austin, TX', fakeFetch);
  assert.equal(austin?.label, 'Austin, TX');
  const hobokenFetch = async (url: string) => {
    if (url.startsWith('/api/place-search')) {
      return { ok: true, json: async () => ({ results: [] }) };
    }
    return {
      ok: true,
      json: async () => ({
        city: 'Hoboken', stateCode: 'NJ', stateSlug: 'new-jersey', stateName: 'New Jersey',
        label: 'Hoboken, NJ', countySlug: null, countyName: null,
        moversHref: '/local-movers/new-jersey', zip: '07030',
      }),
    };
  };
  assert.equal((await resolvePrefillPlace('Hoboken, NJ', hobokenFetch))?.label, 'Hoboken, NJ');
  assert.equal(await resolvePrefillPlace('Hoboken', hobokenFetch), null);
  assert.equal(austin?.zip, '78701');
  // ZIP codes are left to the place input.
  assert.equal(await resolvePrefillPlace('07030', fakeFetch), null);
  assert.equal(await resolvePrefillPlace('   ', fakeFetch), null);
});

test('ambiguous and unmatched prefills stay unresolved and name the missing city and state', async () => {
  const miamiFetch = async (url: string) => {
    if (url.startsWith('/api/place-search')) {
      return {
        ok: true,
        json: async () => ({
          results: [
            hit('Miami', 'FL', 'Florida'),
            hit('Miami', 'OK', 'Oklahoma'),
            hit('Miami', 'IN', 'Indiana'),
            hit('Miami', 'KS', 'Kansas'),
            hit('Miami', 'OH', 'Ohio'),
          ],
        }),
      };
    }
    return { ok: false, json: async () => ({}) };
  };
  const miami = await inspectPrefillPlace('Miami', miamiFetch);
  assert.equal(miami.status, 'ambiguous');
  if (miami.status === 'ambiguous') {
    assert.deepEqual(
      miami.matches.map((row) => row.stateCode),
      ['FL', 'OK', 'IN', 'KS', 'OH']
    );
  }
  assert.equal(await resolvePrefillPlace('Miami', miamiFetch), null);

  const austinFetch = async (url: string) => {
    if (url.startsWith('/api/place-search')) {
      return {
        ok: true,
        json: async () => ({ results: [hit('Austin', 'TX', 'Texas'), hit('Austin', 'MN', 'Minnesota')] }),
      };
    }
    return { ok: false, json: async () => ({}) };
  };
  const austin = await inspectPrefillPlace('Austin', austinFetch);
  assert.equal(austin.status, 'ambiguous');

  const emptyFetch = async () => ({ ok: true, json: async () => ({ results: [] }) });
  assert.equal((await inspectPrefillPlace('Hoboken', emptyFetch)).status, 'unmatched');
  assert.equal((await inspectPrefillPlace('Nowheresville XYZ', emptyFetch)).status, 'unmatched');

  assert.equal(
    continueBlockedReason({
      fromText: 'Hoboken',
      toText: 'Miami',
      fromPlace: null,
      toPlace: null,
    }),
    'Pick a city and state to continue. Moving from still needs it.'
  );
});
