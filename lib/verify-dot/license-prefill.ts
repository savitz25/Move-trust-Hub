import { parseCarrierNumber } from '@/lib/verify-dot/schema';

/** License number from /verify-dot?q= that should run the same lookup as Verify Now. */
export function licenseQueryFromSearch(search: string): string | null {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  if (params.get('mode') === 'name') return null;
  const prefill = (params.get('q') || params.get('carrier') || '').trim();
  if (!prefill || !parseCarrierNumber(prefill)) return null;
  return prefill;
}
