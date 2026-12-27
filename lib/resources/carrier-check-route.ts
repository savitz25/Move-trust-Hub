import { parseCarrierNumber } from '@/lib/verify-dot/schema';

/**
 * One field on the carrier-vs-broker page and the Ask no-match page.
 * A license number opens Verify DOT. Anything else opens the same Ask
 * question a shopper would type: "is <name> a broker".
 * Empty input does not navigate.
 */
export function carrierCheckHref(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;

  const parsed = parseCarrierNumber(text);
  if (parsed) {
    const q =
      parsed.type === 'MC'
        ? `MC ${parsed.value}`
        : /^(?:usdot|dot)\b/i.test(text)
          ? `DOT ${parsed.value}`
          : parsed.value;
    return `/verify-dot?q=${encodeURIComponent(q)}`;
  }

  const loose = text.match(/^(mc|usdot|dot)[-\s#]*(\d{3,8})$/i);
  if (loose) {
    const kind = loose[1]!.toLowerCase();
    const q = kind === 'mc' ? `MC ${loose[2]}` : `DOT ${loose[2]}`;
    return `/verify-dot?q=${encodeURIComponent(q)}`;
  }

  return `/ask?q=${encodeURIComponent(`is ${text} a broker`)}`;
}
