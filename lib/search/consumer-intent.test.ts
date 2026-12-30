import assert from 'node:assert/strict';
import test from 'node:test';
import { parseJourney } from '@/lib/move-ask/journey';
import { parseNameRequest } from '@/lib/move-ask/name';
import {
  extractReputationCompany,
  pickCompanyProfileHref,
  routeConsumerIntent,
} from './consumer-intent';

test('legit, reviews, and scam questions name the company or open Verify', () => {
  const legit = routeConsumerIntent('is american van lines legit');
  assert.equal(legit?.kind, 'company');
  if (legit?.kind === 'company') {
    assert.equal(legit.companyName, 'american van lines');
    assert.match(legit.verifyHref, /^\/verify-dot\?/);
    assert.match(legit.verifyHref, /american\+van\+lines|american%20van%20lines/i);
  }

  const reviews = routeConsumerIntent('american van lines reviews');
  assert.equal(reviews?.kind, 'company');
  if (reviews?.kind === 'company') assert.equal(reviews.companyName, 'american van lines');

  const scam = routeConsumerIntent('is allied van lines a scam?');
  assert.equal(scam?.kind, 'company');
  if (scam?.kind === 'company') assert.equal(scam.companyName, 'allied van lines');

  assert.equal(routeConsumerIntent('Is this mover a scam?')?.kind, 'verify');
  assert.equal(extractReputationCompany("I'm moving from Florida to New Jersey"), null);
});

test('a single profile wins and several names fall through', () => {
  assert.equal(
    pickCompanyProfileHref('American Van Lines', [
      { displayName: 'American Van Lines', href: '/companies/american-van-lines' },
      { displayName: 'American Van Lines of SF LLC', href: '/companies/other' },
    ]),
    '/companies/american-van-lines'
  );
  assert.equal(
    pickCompanyProfileHref('American Van Lines', [
      { displayName: 'American Van Lines of Miami', href: '/companies/miami' },
      { displayName: 'American Van Lines of SF LLC', href: '/companies/sf' },
    ]),
    null
  );
});

test('quote and estimate questions open Quote Check', () => {
  assert.deepEqual(routeConsumerIntent('is my moving quote fair'), {
    kind: 'quote',
    href: '/tools/move-quote-check',
  });
  assert.equal(routeConsumerIntent('is this moving estimate too high?')?.kind, 'quote');
});

test('personal moves and state pairs open Move Plan with both ends', () => {
  const sentence = routeConsumerIntent("I'm moving from Florida to New Jersey");
  assert.equal(sentence?.kind, 'move_plan');
  if (sentence?.kind === 'move_plan') {
    assert.equal(sentence.origin, 'Florida');
    assert.equal(sentence.destination, 'New Jersey');
    assert.equal(sentence.href, '/my-move?from=Florida&to=New+Jersey');
  }

  const spoken = routeConsumerIntent('I am moving from Florida to New Jersey');
  assert.equal(spoken?.kind, 'move_plan');
  if (spoken?.kind === 'move_plan') {
    assert.equal(spoken.origin, 'Florida');
    assert.equal(spoken.destination, 'New Jersey');
  }

  const codes = routeConsumerIntent('FL to NJ');
  assert.equal(codes?.kind, 'move_plan');
  if (codes?.kind === 'move_plan') {
    assert.equal(codes.origin, 'Florida');
    assert.equal(codes.destination, 'New Jersey');
    assert.equal(codes.href, '/my-move?from=Florida&to=New+Jersey');
  }

  const city = routeConsumerIntent('I am moving from Miami to New York');
  assert.equal(city?.kind, 'move_plan');
  if (city?.kind === 'move_plan') {
    assert.equal(city.origin, 'Miami');
    assert.equal(city.destination, 'New York');
    assert.equal(city.href.includes('company'), false);
  }

  const bare = routeConsumerIntent('I am moving');
  assert.equal(bare?.kind, 'move_plan');
  if (bare?.kind === 'move_plan') assert.equal(bare.href, '/my-move');
});

test('cost questions open the calculator and a route guide when one exists', () => {
  const withGuide = routeConsumerIntent('how much does it cost to move from Florida to New York');
  assert.equal(withGuide?.kind, 'cost');
  if (withGuide?.kind === 'cost') {
    assert.match(withGuide.href, /^\/moving-calculator\?/);
    assert.match(withGuide.href, /from=Florida/);
    assert.match(withGuide.href, /to=New\+York/);
    assert.equal(withGuide.guideHref, '/resources/routes/florida-to-new-york');
    assert.match(withGuide.href, /guide=%2Fresources%2Froutes%2Fflorida-to-new-york/);
  }

  const noGuide = routeConsumerIntent('what is the cost of moving from Florida to New Jersey');
  assert.equal(noGuide?.kind, 'cost');
  if (noGuide?.kind === 'cost') {
    assert.equal(noGuide.guideHref, undefined);
    assert.equal(noGuide.href.includes('guide='), false);
    assert.match(noGuide.href, /from=Florida/);
    assert.match(noGuide.href, /to=New\+Jersey/);
  }

  const bareCost = routeConsumerIntent('how much does moving cost');
  assert.equal(bareCost?.kind, 'cost');
  if (bareCost?.kind === 'cost') assert.equal(bareCost.href, '/moving-calculator');
});

test('a personal move is not stored as a company name', () => {
  const journey = parseJourney("I'm moving from Florida to New Jersey");
  assert.equal(journey?.companyName, undefined);
  assert.equal(journey?.origin?.state, 'FL');
  assert.equal(journey?.destination?.state, 'NJ');
  assert.equal(parseNameRequest('I am moving'), null);
  assert.equal(parseNameRequest("I'm moving from Florida to New Jersey"), null);
});

test('license how-to opens Verify DOT and ranking stays with research', () => {
  assert.deepEqual(routeConsumerIntent('how do I check if a mover is licensed'), {
    kind: 'license',
    href: '/verify-dot',
  });
  assert.equal(routeConsumerIntent('how do I check whether a mover is licensed?')?.kind, 'license');
  assert.equal(routeConsumerIntent('JK Moving Services licensed?'), null);
  assert.equal(routeConsumerIntent('What is the best mover in Florida?'), null);
  assert.equal(routeConsumerIntent('Cheapest mover from Florida to New York'), null);
});

test('city-to-city moves open Move Plan even without "I am"', () => {
  const city = routeConsumerIntent('moving from chicago to denver');
  assert.equal(city?.kind, 'move_plan');
  if (city?.kind === 'move_plan') {
    assert.equal(city.origin, 'chicago');
    assert.equal(city.destination, 'denver');
    assert.equal(city.href, '/my-move?from=chicago&to=denver');
  }

  const titled = routeConsumerIntent('Moving from Chicago to Denver');
  assert.equal(titled?.kind, 'move_plan');
  if (titled?.kind === 'move_plan') {
    assert.equal(titled.origin, 'Chicago');
    assert.equal(titled.destination, 'Denver');
  }
});

test('an unnamed broker or carrier question explains the role instead of listing companies', () => {
  assert.deepEqual(routeConsumerIntent('is my mover a broker'), {
    kind: 'role_guide',
    href: '/resources/carrier-vs-broker?check=one',
  });
  assert.equal(routeConsumerIntent('is this company a carrier?')?.kind, 'role_guide');
  assert.equal(routeConsumerIntent('is allied van lines a broker'), null);
  assert.equal(routeConsumerIntent('is american van lines legit')?.kind, 'company');
});

