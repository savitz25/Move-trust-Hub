/**
 * Read household-goods motor-carrier authority from a SAFER company snapshot.
 * Returns null when the operating-authority cell is not on the page.
 * "Motor Carrier of Property (Except Household Goods)" is not a yes.
 */
export function householdGoodsMotorCarrierFromSaferHtml(html: string): boolean | null {
  const match = html.match(
    /Operating Authority Status:<\/A><\/TH>\s*<TD[^>]*>([\s\S]*?)<\/TD>/i
  );
  if (!match?.[1]) return null;
  const lines = match[1]
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0 && !/licensing and insurance/i.test(line));
  if (!lines.length) return null;
  return lines.some((line) => /^motor carrier of household goods$/i.test(line));
}
