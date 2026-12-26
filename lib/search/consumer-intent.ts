import { localStates } from '@/lib/local-movers/states';
import { normalizeName } from '@/lib/move-ask/name';
import { routeGuides } from '@/lib/resources/routes';

export type ConsumerIntent =
  | { kind: 'company'; companyName: string; verifyHref: string }
  | { kind: 'verify'; href: '/verify-dot' }
  | { kind: 'quote'; href: '/tools/move-quote-check' }
  | { kind: 'move_plan'; href: string; origin: string; destination: string }
  | { kind: 'cost'; href: string; guideHref?: string }
  | { kind: 'license'; href: '/verify-dot' }
  | { kind: 'role_guide'; href: '/resources/carrier-vs-broker?check=one' };

export type StateRoute = {
  origin: string;
  destination: string;
  originCode: string;
  destinationCode: string;
};

const CODE_TO_NAME = new Map(localStates.map((state) => [state.code, state.name]));
const NAME_TO_CODE = new Map(localStates.map((state) => [state.name.toLowerCase(), state.code]));

const STATE_PATTERN = localStates
  .flatMap((state) => [state.name, state.code])
  .sort((a, b) => b.length - a.length)
  .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');

const STATE_TO_STATE = new RegExp(`\\b(${STATE_PATTERN})\\s+to\\s+(${STATE_PATTERN})\\b`, 'i');

function resolveStateToken(raw: string): { code: string; label: string } | null {
  const value = raw.trim().replace(/[.,]+$/g, '').replace(/\s+/g, ' ');
  if (!value) return null;
  const code = value.toUpperCase();
  if (/^[A-Z]{2}$/.test(code) && CODE_TO_NAME.has(code)) {
    return { code, label: CODE_TO_NAME.get(code)! };
  }
  const byName = NAME_TO_CODE.get(value.toLowerCase());
  if (!byName) return null;
  return { code: byName, label: CODE_TO_NAME.get(byName)! };
}

export function extractStateRoute(text: string): StateRoute | null {
  const fromTo = text.match(/\bfrom\s+(.+?)\s+to\s+(.+?)(?=\s*[?.!,]|$)/i);
  if (fromTo) {
    const origin = resolveStateToken(fromTo[1] ?? '');
    const destination = resolveStateToken(fromTo[2] ?? '');
    if (origin && destination && origin.code !== destination.code) {
      return {
        origin: origin.label,
        destination: destination.label,
        originCode: origin.code,
        destinationCode: destination.code,
      };
    }
  }
  const pair = text.match(STATE_TO_STATE);
  if (!pair) return null;
  const origin = resolveStateToken(pair[1] ?? '');
  const destination = resolveStateToken(pair[2] ?? '');
  if (!origin || !destination || origin.code === destination.code) return null;
  return {
    origin: origin.label,
    destination: destination.label,
    originCode: origin.code,
    destinationCode: destination.code,
  };
}

function isRankingQuery(q: string): boolean {
  return (
    /\b(best|safest|most trustworthy|least risky|top[- ]?rated|highest[- ]?rated|most trusted|recommended|cheapest|lowest price)\b/i.test(q) &&
    /\b(mover|carrier|broker|moving compan)/i.test(q)
  );
}

function isQuoteQuestion(q: string): boolean {
  return /\b(quotes?|estimates?|estimating)\b/i.test(q);
}

function isLicenseHowTo(q: string): boolean {
  return (
    /\bhow (?:do|can|to|would)\b[\s\S]{0,80}\b(?:licen[cs]e|licen[cs]ed|authority|usdot|dot number)\b/i.test(q) ||
    /\b(?:check|verify)\b[\s\S]{0,40}\b(?:if|whether)\b[\s\S]{0,40}\b(?:mover|carrier|company)\b[\s\S]{0,40}\b(?:licen[cs]ed|licen[cs]e)\b/i.test(q)
  );
}


function isUnnamedRoleQuestion(q: string): boolean {
  if (!/\b(?:brokers?|carriers?)\b/i.test(q)) return false;
  if (/\b(?:usdot|dot|mc)\s*#?\s*\d{3,}/i.test(q)) return false;
  return /\b(?:my|this|our|your)\s+(?:mover|moving company|company)\b/i.test(q);
}

function isReputationQuestion(q: string): boolean {
  return /\b(legit|legitimate|reviews?|scam|scams|fraud|fraudulent)\b/i.test(q);
}

function isCostQuestion(q: string): boolean {
  return (
    /\b(how much|cost to move|moving costs?|how expensive|price to move|what will it cost)\b/i.test(q) ||
    /\bcost of\b/i.test(q) ||
    /\bwhat(?:'s| is| does)\b[\s\S]{0,40}\bcost\b/i.test(q)
  );
}

function isPersonalMove(q: string): boolean {
  return /\b(?:i(?:\s+am|'m)|we(?:\s+are|'re))\s+moving\b/i.test(q);
}

export function extractReputationCompany(raw: string): string | null {
  let text = raw.trim().replace(/[?!.]+$/g, '').trim();
  text = text.replace(/^(?:is|are|was|were)\s+/i, '');
  text = text.replace(/^(?:reviews?|complaints?|scam report)\s+(?:of|for|about|on)\s+/i, '');
  text = text.replace(
    /\s+(?:a\s+|an\s+|the\s+)?(?:legit|legitimate|real|safe|trustworthy|scam|fraud|fraudulent|reviews?|complaints?|any good|worth it)\b.*$/i,
    ''
  );
  text = text.replace(/\s+(?:moving company|mover|company)$/i, '').trim();
  if (!text) return null;
  if (/^(?:this|that|my|your|a|an|the)(?:\s+\w+)?$/i.test(text)) return null;
  if (/^(?:i(?:\s+am|'m)|we(?:\s+are|'re))\s+moving\b/i.test(text)) return null;
  if (/^(?:mover|movers|company|carrier|broker)s?$/i.test(text)) return null;
  if (text.split(/\s+/).length > 8) return null;
  return text;
}

export function pickCompanyProfileHref(
  companyName: string,
  results: Array<{ displayName: string; href: string | null }>
): string | null {
  const want = normalizeName(companyName);
  const exact = results.filter((row) => row.href && normalizeName(row.displayName) === want);
  if (exact.length === 1) return exact[0]!.href;
  if (results.length === 1 && results[0]?.href) return results[0].href;
  return null;
}

function verifyHref(companyName: string): string {
  const params = new URLSearchParams({ mode: 'name', q: companyName });
  return `/verify-dot?${params.toString()}`;
}

function movePlanHref(route: StateRoute): string {
  const params = new URLSearchParams({ from: route.origin, to: route.destination });
  return `/my-move?${params.toString()}`;
}

export function findRouteGuideHref(originCode: string, destinationCode: string): string | undefined {
  const guide = routeGuides.find(
    (route) => route.fromState === originCode && route.toState === destinationCode
  );
  return guide ? `/resources/routes/${guide.slug}` : undefined;
}

function costHref(route: StateRoute | null): { href: string; guideHref?: string } {
  const params = new URLSearchParams();
  let guideHref: string | undefined;
  if (route) {
    params.set('from', route.origin);
    params.set('to', route.destination);
    guideHref = findRouteGuideHref(route.originCode, route.destinationCode);
    if (guideHref) params.set('guide', guideHref);
  }
  const query = params.toString();
  return { href: query ? `/moving-calculator?${query}` : '/moving-calculator', guideHref };
}

function looseEndpoints(text: string): { origin: string; destination: string } | null {
  const fromTo = text.match(/\bfrom\s+(.+?)\s+to\s+(.+?)(?=\s*[?.!,]|$)/i);
  if (!fromTo) return null;
  const origin = (fromTo[1] ?? '').trim().replace(/\s+/g, ' ');
  const destination = (fromTo[2] ?? '').trim().replace(/\s+/g, ' ');
  if (!origin || !destination || origin.length > 40 || destination.length > 40) return null;
  if (/^(?:i(?:\s+am|'m)|we(?:\s+are|'re))\b/i.test(origin)) return null;
  return { origin, destination };
}

function bareRouteQuery(q: string, route: StateRoute): boolean {
  const bare = q.trim().replace(/[?!.]+$/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
  const named = `${route.origin} to ${route.destination}`.toLowerCase();
  const coded = `${route.originCode} to ${route.destinationCode}`.toLowerCase();
  return (
    bare === named ||
    bare === coded ||
    bare === `from ${named}` ||
    bare === `moving from ${named}`
  );
}

/**
 * Route plain consumer language to a real tool or profile.
 * Ranking and cheapest questions stay with specialist research.
 * Returns null when the specialist /ask flow should answer.
 */
export function routeConsumerIntent(raw: string): ConsumerIntent | null {
  const q = raw.trim();
  if (!q) return null;
  if (isRankingQuery(q)) return null;

  if (isQuoteQuestion(q)) return { kind: 'quote', href: '/tools/move-quote-check' };
  if (isLicenseHowTo(q)) return { kind: 'license', href: '/verify-dot' };
  if (isUnnamedRoleQuestion(q)) {
    return { kind: 'role_guide', href: '/resources/carrier-vs-broker?check=one' };
  }

  if (isReputationQuestion(q)) {
    const companyName = extractReputationCompany(q);
    if (!companyName) return { kind: 'verify', href: '/verify-dot' };
    return { kind: 'company', companyName, verifyHref: verifyHref(companyName) };
  }

  const route = extractStateRoute(q);
  if (isCostQuestion(q)) {
    const cost = costHref(route);
    return { kind: 'cost', href: cost.href, guideHref: cost.guideHref };
  }

  const statedMove =
    isPersonalMove(q) ||
    /\bmov(?:e|ing)\s+from\b/i.test(q) ||
    Boolean(route && bareRouteQuery(q, route));
  if (statedMove) {
    if (route) {
      return {
        kind: 'move_plan',
        href: movePlanHref(route),
        origin: route.origin,
        destination: route.destination,
      };
    }
    const loose = looseEndpoints(q);
    if (loose) {
      const params = new URLSearchParams({ from: loose.origin, to: loose.destination });
      return { kind: 'move_plan', href: `/my-move?${params.toString()}`, origin: loose.origin, destination: loose.destination };
    }
    return { kind: 'move_plan', href: '/my-move', origin: '', destination: '' };
  }

  return null;
}
