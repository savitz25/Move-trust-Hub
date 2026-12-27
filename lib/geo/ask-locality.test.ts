import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyAskLocality } from './ask-locality';
import { parseNameRequest } from '@/lib/move-ask/name';
import { planMoveRequest } from '@/lib/move-ask/plan';
import { routeConsumerIntent } from '@/lib/search/consumer-intent';

function place(q: string) {
  const found = classifyAskLocality(q);
  assert.equal(found.kind, 'place', q);
  if (found.kind !== 'place') throw new Error(q);
  return found;
}

test('single-state cities resolve and ambiguous names stay chips', () => {
  const newark = classifyAskLocality('movers in newark');
  if (newark.kind === 'place') {
    assert.equal(newark.hit.stateCode, 'NJ');
    assert.equal(newark.hit.city, 'Newark');
  } else {
    assert.equal(newark.kind, 'choose');
    if (newark.kind === 'choose') {
      assert.ok(newark.options.some((option) => option.label === 'Newark, NJ'));
      assert.ok(newark.options.every((option) => option.href.includes('/ask?q=')));
    }
  }

  const jersey = place('movers in jersey city');
  assert.equal(jersey.hit.label, 'Jersey City, NJ');
  assert.match(jersey.countyHref, /\/local-movers\/new-jersey\/hudson$/);

  const hoboken = place('moving companies near hoboken');
  assert.equal(hoboken.hit.label, 'Hoboken, NJ');
  assert.match(hoboken.countyHref, /\/local-movers\/new-jersey\/hudson$/);

  assert.equal(place('movers in west palm beach').hit.label, 'West Palm Beach, FL');
  assert.equal(place('kissimmee movers').hit.label, 'Kissimmee, FL');
  assert.equal(place('st. petersburg movers').hit.label, 'St. Petersburg, FL');
  assert.equal(place('movers in saint petersburg').hit.label, 'St. Petersburg, FL');
  assert.equal(place('movers in st petersburg').hit.label, 'St. Petersburg, FL');
  assert.equal(place('movers in st. louis').hit.city, 'St. Louis');
  assert.equal(place('movers in saint louis').hit.label, place('movers in st. louis').hit.label);
  assert.equal(place('st. augustine movers').hit.label, 'St. Augustine, FL');
  assert.equal(place('saint augustine movers').hit.label, 'St. Augustine, FL');
  assert.equal(place('movers in port st. lucie').hit.label, 'Port St. Lucie, FL');
  assert.equal(place('movers in port saint lucie').hit.label, 'Port St. Lucie, FL');
  assert.equal(place('movers in fort lauderdale').hit.label, 'Fort Lauderdale, FL');
  assert.equal(place('movers in ft lauderdale').hit.label, 'Fort Lauderdale, FL');
  assert.equal(place('movers in ft. lauderdale').hit.label, 'Fort Lauderdale, FL');
  assert.equal(place('movers in boise').hit.label, 'Boise, ID');
  assert.match(place('movers in boise').countyHref, /\/local-movers\/idaho\/ada$/);

  const tampa = place('moving companies near tampa fl');
  assert.equal(tampa.hit.label, 'Tampa, FL');
  assert.equal(place('tampa fl movers').hit.label, 'Tampa, FL');
  assert.equal(place('movers near tampa fl').hit.label, 'Tampa, FL');

  const naples = classifyAskLocality('movers in naples');
  if (naples.kind === 'place') assert.equal(naples.hit.stateCode, 'FL');
  else {
    assert.equal(naples.kind, 'choose');
    if (naples.kind === 'choose') {
      assert.ok(naples.options.some((option) => option.label === 'Naples, FL'));
    }
  }
  assert.equal(place('naples fl movers').hit.label, 'Naples, FL');

  assert.equal(classifyAskLocality('movers near 32801').kind, 'zip');
  assert.equal(classifyAskLocality('movers in 07102').kind, 'zip');
  assert.equal(classifyAskLocality('movers near me').kind, 'near_me');
  assert.equal(classifyAskLocality('moving companies around me').kind, 'near_me');

  const portland = classifyAskLocality('movers in portland');
  assert.equal(portland.kind, 'choose');
  if (portland.kind === 'choose') {
    assert.deepEqual(
      portland.options.map((option) => option.label),
      ['Portland, OR', 'Portland, IN', 'Portland, ME'],
    );
  }
  assert.equal(place('movers in Portland, OR').hit.label, 'Portland, OR');

  const springfield = classifyAskLocality('movers in springfield');
  assert.equal(springfield.kind, 'choose');

  const jacksonville = place('movers in jacksonville');
  assert.equal(jacksonville.hit.label, 'Jacksonville, FL');
  assert.equal(jacksonville.assumed, true);
  assert.ok(jacksonville.also.some((option) => option.label === 'Jacksonville, NC'));
  assert.ok(jacksonville.also.length >= 1);
});

test('reversed place names are places, not company names, and routes stay routes', () => {
  const orlando = place('orlando movers');
  assert.equal(orlando.reversed, true);
  assert.equal(orlando.hit.label, 'Orlando, FL');
  assert.match(orlando.nameSearchHref ?? '', /company%20named%20orlando%20movers/i);
  assert.equal(place('tampa movers').hit.label, 'Tampa, FL');

  assert.equal(classifyAskLocality('moving from chicago to denver').kind, 'none');
  assert.equal(classifyAskLocality('company named orlando movers').kind, 'none');
  assert.equal(classifyAskLocality('florida movers').kind, 'none');
  assert.equal(classifyAskLocality('is allied van lines a broker').kind, 'none');
});

test('place questions plan a recorded-headquarters city search', () => {
  const newark = planMoveRequest({ q: 'movers in jersey city' });
  assert.equal(newark.query.journey, undefined);
  assert.equal(newark.query.executor, 'directory');
  assert.equal(newark.query.directoryRequest?.geography?.city, 'Jersey City');
  assert.equal(newark.query.directoryRequest?.geography?.stateCode, 'NJ');
  assert.equal(newark.query.mode, 'entity');

  const orlando = planMoveRequest({ q: 'orlando movers' });
  assert.equal(orlando.query.nameQuery, undefined);
  assert.equal(orlando.query.directoryRequest?.geography?.city, 'Orlando');
  assert.equal(orlando.query.directoryRequest?.geography?.stateCode, 'FL');

  const near = planMoveRequest({ q: 'moving companies near tampa fl' });
  assert.equal(near.query.journey, undefined);
  assert.equal(near.query.directoryRequest?.geography?.city, 'Tampa');
  assert.equal(near.query.directoryRequest?.geography?.stateCode, 'FL');

  const route = routeConsumerIntent('moving from chicago to denver');
  assert.equal(route?.kind, 'move_plan');
  assert.equal(planMoveRequest({ q: 'movers in tampa' }).query.directoryRequest?.geography?.city, 'Tampa');
  assert.equal(planMoveRequest({ q: 'movers in boca raton' }).query.directoryRequest?.geography?.city, 'Boca Raton');

  const carriers = planMoveRequest({ q: 'carriers in Austin Texas' });
  assert.equal(carriers.query.role, 'carrier');
  assert.equal(carriers.query.directoryRequest?.geography?.city, 'Austin');
  assert.equal(carriers.query.directoryRequest?.role, 'Carrier');
  const brokers = planMoveRequest({ q: 'brokers in jersey city' });
  assert.equal(brokers.query.role, 'broker');
  assert.equal(brokers.query.directoryRequest?.geography?.city, 'Jersey City');
  assert.equal(classifyAskLocality('carriers in 78701').kind, 'zip');
  assert.equal(classifyAskLocality('carriers serving Austin Texas').kind, 'none');
});

test('state licensing wording names New Jersey only for New Jersey', () => {
  const miami = planMoveRequest({ q: 'movers in miami' });
  const text = JSON.stringify(miami.interpretation) + JSON.stringify(miami.query.constraints);
  assert.doesNotMatch(text, /NJ/);
  assert.match(text, /Florida|FL/);

  const atlanta = planMoveRequest({ q: 'movers in atlanta' });
  const georgia = JSON.stringify(atlanta.interpretation) + JSON.stringify(atlanta.query.constraints);
  assert.doesNotMatch(georgia, /NJ/);

  const nj = planMoveRequest({ q: 'movers in new jersey' });
  const jersey = JSON.stringify(nj.interpretation) + JSON.stringify(nj.query.constraints);
  assert.match(jersey, /NJ/);
  assert.match(jersey, /not an NJ licensing roster|NJ state licensing/);
});

test('broker and carrier questions keep the company name', () => {
  for (const q of [
    'is allied van lines a broker',
    'is allied van lines a carrier',
    'is united van lines a broker',
    'is american van lines a broker',
    'is allied van lines a moving broker',
    'is zzzz moving co a broker',
  ]) {
    const parsed = parseNameRequest(q);
    assert.equal(parsed?.task, 'classification', q);
    assert.doesNotMatch(parsed?.name ?? '', /^is /i, q);
    const plan = planMoveRequest({ q });
    assert.equal(plan.query.nameQuery, parsed?.name, q);
    assert.notEqual(plan.query.nameQuery, q);
  }

  assert.equal(parseNameRequest('allied van lines broker or carrier')?.name, 'allied van lines');
  assert.equal(parseNameRequest('is allied van lines licensed')?.name, 'allied van lines');
  assert.equal(routeConsumerIntent('is american van lines legit')?.kind, 'company');
  assert.equal(routeConsumerIntent('is my mover a broker')?.kind, 'role_guide');
  assert.equal(routeConsumerIntent('is allied van lines legit')?.kind, 'company');
});
