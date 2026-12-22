import { haversineMiles } from '@/lib/auto-transport/distance';
import zip3Centroids from '@/lib/moving-calculator/zip3-centroids.json';

/** Shown until both ZIP codes can produce a range. */
export const COST_RANGE_PROMPT =
  'Enter pickup and delivery ZIP codes to see an estimated cost range.';

export const COST_RANGE_NOT_BINDING = 'Actual quotes vary. Not a binding estimate.';

export const COST_RANGE_DISCLAIMER =
  'This is an independent research estimate, not a quote.';

const DISPLAY_LOW_FACTOR = 1.5;
const DISPLAY_HIGH_FACTOR = 2.4;

/** Shown when both ZIP codes are five digits but one cannot be placed. */
export const COST_RANGE_UNPLACED =
  'One of these ZIP codes could not be placed. Check it, or try a nearby ZIP code.';

/**
 * ZIP3 prefixes outside the contiguous states, grouped by region. A move that
 * leaves or enters a region uses the island band; a move within one region
 * (for example, inside Oahu or inside Alaska) uses the distance bands.
 */
const OFFSHORE_REGION_BY_PREFIX: Record<string, string> = {
  '967': 'HI',
  '968': 'HI',
  '995': 'AK',
  '996': 'AK',
  '997': 'AK',
  '998': 'AK',
  '999': 'AK',
  '006': 'PR',
  '007': 'PR',
  '009': 'PR',
  '008': 'VI',
  '969': 'PACIFIC',
};

function offshoreRegion(zip: string): string | null {
  return OFFSHORE_REGION_BY_PREFIX[zip.slice(0, 3)] ?? null;
}

const centroids = zip3Centroids as unknown as Record<string, [number, number]>;

export type CostBandId =
  | 'short'
  | 'regional'
  | 'long-haul'
  | 'cross-country'
  | 'cross-country-plus'
  | 'island';

type CostBand = {
  id: CostBandId;
  label: string;
  lowPerCf: number;
  highPerCf: number;
  summary: string;
};

const SHORT_BAND: CostBand = {
  id: 'short',
  label: 'Short',
  lowPerCf: 2.5,
  highPerCf: 3,
  summary: 'Based on typical short-distance rates for this volume and distance.',
};

const REGIONAL_BAND: CostBand = {
  id: 'regional',
  label: 'Regional',
  lowPerCf: 3.25,
  highPerCf: 4,
  summary: 'Based on typical regional rates for this volume and distance.',
};

const LONG_HAUL_BAND: CostBand = {
  id: 'long-haul',
  label: 'Long-haul',
  lowPerCf: 3.35,
  highPerCf: 3.9,
  summary: 'Based on typical long-distance rates for this volume and distance.',
};

const CROSS_COUNTRY_BAND: CostBand = {
  id: 'cross-country',
  label: 'Cross-country',
  lowPerCf: 3.85,
  highPerCf: 4.5,
  summary: 'Based on typical cross-country rates for this volume and distance.',
};

const CROSS_COUNTRY_PLUS_BAND: CostBand = {
  id: 'cross-country-plus',
  label: 'Cross-country+',
  lowPerCf: 4.25,
  highPerCf: 4.75,
  summary: 'Based on typical cross-country rates for this volume and distance.',
};

const ISLAND_BAND: CostBand = {
  id: 'island',
  label: 'Island / Hawaii / Alaska',
  lowPerCf: 12,
  highPerCf: 15,
  summary: 'Based on typical Hawaii, Alaska, and island rates for this volume and distance.',
};

export type MoveCostEstimate = {
  miles: number | null;
  bandId: CostBandId;
  bandLabel: string;
  lowDollars: number;
  highDollars: number;
  summary: string;
};

/** Keep typed ZIP text to digits, at most five. */
export function normalizeZipInput(raw: string): string {
  return String(raw ?? '').replace(/\D/g, '').slice(0, 5);
}

export function costBandForMiles(miles: number): CostBand {
  if (miles < 300) return SHORT_BAND;
  if (miles < 900) return REGIONAL_BAND;
  if (miles < 1500) return LONG_HAUL_BAND;
  if (miles < 2000) return CROSS_COUNTRY_BAND;
  return CROSS_COUNTRY_PLUS_BAND;
}

function centroidForZip(zip: string): { lat: number; lng: number } | null {
  const point = centroids[zip.slice(0, 3)];
  if (!point) return null;
  const lat = Number(point[0]);
  const lng = Number(point[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

function dollarsFor(volumeCuFt: number, ratePerCf: number, factor: number): number {
  return Math.round(volumeCuFt * ratePerCf * factor);
}

/**
 * Approximate linehaul from cubic feet and ZIP3 haversine distance.
 * Returns null when volume is zero, a ZIP is missing, not five digits, or cannot be placed.
 */
export function estimateMoveCostRange(
  volumeCuFt: number,
  pickupZip: string,
  deliveryZip: string
): MoveCostEstimate | null {
  try {
    if (!Number.isFinite(volumeCuFt) || volumeCuFt <= 0) return null;
    const pickup = normalizeZipInput(pickupZip);
    const delivery = normalizeZipInput(deliveryZip);
    if (!/^\d{5}$/.test(pickup) || !/^\d{5}$/.test(delivery)) return null;

    const pickupRegion = offshoreRegion(pickup);
    const deliveryRegion = offshoreRegion(delivery);
    const island = Boolean(pickupRegion || deliveryRegion) && pickupRegion !== deliveryRegion;

    let miles: number | null = null;
    let band = ISLAND_BAND;
    if (!island) {
      const from = centroidForZip(pickup);
      const to = centroidForZip(delivery);
      if (!from || !to) return null;
      const straight = haversineMiles(from, to);
      if (!Number.isFinite(straight)) return null;
      miles = Math.round(straight);
      band = costBandForMiles(straight);
    }

    const lowDollars = dollarsFor(volumeCuFt, band.lowPerCf, DISPLAY_LOW_FACTOR);
    const highDollars = dollarsFor(volumeCuFt, band.highPerCf, DISPLAY_HIGH_FACTOR);
    return {
      miles,
      bandId: band.id,
      bandLabel: band.label,
      lowDollars,
      highDollars: Math.max(lowDollars, highDollars),
      summary: band.summary,
    };
  } catch {
    return null;
  }
}

const currency = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

/** True when both inputs are complete five-digit ZIP codes. */
export function hasCompleteZipPair(pickupZip: string, deliveryZip: string): boolean {
  return (
    /^\d{5}$/.test(normalizeZipInput(pickupZip)) && /^\d{5}$/.test(normalizeZipInput(deliveryZip))
  );
}

export function formatCostRange(lowDollars: number, highDollars: number): string {
  return `${currency.format(lowDollars)} – ${currency.format(highDollars)}`;
}
