/**
 * Side-by-side comparison of two estimates.
 * No winner verdict. Normalize assumptions, not just sticker price.
 */

import type { QuoteCheckDirectoryRole } from '@/lib/move-quote-check/directory-role';
import type { QuoteCheckAnswers } from '@/lib/move-quote-check/types';
import { formatUsd, parseQuoteMoney } from '@/lib/move-quote-check/format-money';
import { VALUATION_NOT_CONFIRMED } from '@/lib/move-quote-check/rules';
import {
  compareInventoryToEstimate,
  defaultInventoryConfirmation,
  type InventoryComparison,
  type InventoryConfirmation,
  type UserInventoryTotals,
} from '@/lib/move-quote-check/inventory-compare';

function parseMoney(raw: string): number | null {
  return parseQuoteMoney(raw);
}

function parsePositive(raw: string): number | null {
  const n = Number(String(raw).replace(/[,$]/g, '').trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function labelEstimateType(t: QuoteCheckAnswers['estimateType']): string {
  switch (t) {
    case 'binding':
      return 'Binding';
    case 'non_binding':
      return 'Non-binding';
    case 'binding_nte':
      return 'Binding NTE / similar';
    default:
      return 'Unclear';
  }
}

function labelRole(r: QuoteCheckAnswers['companyRole']): string {
  if (r === 'carrier') return 'Carrier / mover';
  if (r === 'broker') return 'Broker';
  return 'Unclear';
}

type StatedRole = QuoteCheckDirectoryRole | 'unclear';

/** FMCSA directory role wins over the role written on the estimate. */
function effectiveCompanyRole(
  wording: QuoteCheckAnswers['companyRole'],
  directory: QuoteCheckDirectoryRole | null | undefined
): StatedRole {
  if (directory === 'broker' || directory === 'carrier' || directory === 'both') return directory;
  if (wording === 'broker' || wording === 'carrier') return wording;
  return 'unclear';
}

function labelStatedRole(role: StatedRole): string {
  if (role === 'carrier') return 'Carrier / mover';
  if (role === 'broker') return 'Broker';
  if (role === 'both') return 'Carrier and broker';
  return labelRole('unclear');
}

function roleSentence(label: 'A' | 'B', role: StatedRole): string {
  if (role === 'unclear') return `${label}'s role is not stated.`;
  if (role === 'broker') return `${label} is described as a broker.`;
  if (role === 'carrier') return `${label} is described as a carrier / mover.`;
  return `${label} holds both carrier and broker authority.`;
}

function labelYesNo(v: QuoteCheckAnswers['packingIncluded']): string {
  if (v === 'yes') return 'Yes';
  if (v === 'no') return 'No';
  return 'Unclear';
}

function labelValuation(v: QuoteCheckAnswers['valuation']): string {
  if (v === 'released') return 'You entered Released value — not verified coverage';
  if (v === 'full_value') return 'You entered Full Value Protection — not verified coverage';
  return VALUATION_NOT_CONFIRMED;
}

function labelSurvey(v: QuoteCheckAnswers['surveyBasis']): string {
  switch (v) {
    case 'in_home':
      return 'In-home';
    case 'virtual':
      return 'Virtual/video';
    case 'phone_only':
      return 'Phone only / none';
    default:
      return 'Unclear';
  }
}

function labelInventory(v: QuoteCheckAnswers['inventoryDetail']): string {
  switch (v) {
    case 'itemized':
      return 'Itemized';
    case 'room_or_volume':
      return 'Room/volume only';
    case 'little_or_none':
      return 'Little/none';
    default:
      return 'Unclear';
  }
}

function labelDeposit(a: QuoteCheckAnswers): string {
  const d = parseMoney(a.depositAmount);
  const method =
    a.paymentMethod === 'not_sure' ? '' : ` · ${a.paymentMethod.replace('_', ' ')}`;
  if (d == null) return a.depositTiming === 'none' ? 'None' : 'Not stated';
  return `${formatUsd(d)}${method}`;
}

export type CompareMatrixRow = {
  id: string;
  label: string;
  valueA: string;
  valueB: string;
  differs: boolean;
  material: boolean;
  note?: string;
};

export type CompareCallout = {
  id: string;
  severity: 'info' | 'review' | 'high';
  title: string;
  body: string;
};

export type EstimateSideSummary = {
  label: 'A' | 'B';
  companyName: string;
  usdot: string;
  price: number | null;
  cuFt: number | null;
  weightLbs: number | null;
  estimateType: string;
  educational110: number | null;
};

export type TwoEstimateCompareReport = {
  sideA: EstimateSideSummary;
  sideB: EstimateSideSummary;
  price: {
    priceA: number | null;
    priceB: number | null;
    absDiff: number | null;
    lowerSticker: 'A' | 'B' | 'tie' | 'unknown';
    snapshotLine: string;
  };
  callouts: CompareCallout[];
  matrix: CompareMatrixRow[];
  inventory: {
    againstA: InventoryComparison | null;
    againstB: InventoryComparison | null;
    fartherFromInventory: 'A' | 'B' | 'tie' | 'unknown';
    inventoryLine: string | null;
  };
  questions: string[];
  educationalDisclaimer: string;
  /** Template paragraph. No model call. */
  tradeoffSummary: string;
};

function educational110(answers: QuoteCheckAnswers): number | null {
  if (answers.estimateType !== 'non_binding') return null;
  if (answers.moveScope !== 'interstate') return null;
  const t = parseMoney(answers.estimatedTotal);
  if (t == null || t <= 0) return null;
  return Math.round(t * 1.1 * 100) / 100;
}

function perCubicFootLabel(price: number | null, cuFt: number | null): string {
  if (price == null || cuFt == null || cuFt <= 0) return '—';
  return `${formatUsd(price / cuFt)} / cu ft`;
}

function depositParts(answers: QuoteCheckAnswers): {
  dollars: number | null;
  pct: number | null;
  label: string;
} {
  const dollars = parseMoney(answers.depositAmount);
  const total = parseMoney(answers.estimatedTotal);
  if (dollars == null) return { dollars: null, pct: null, label: 'Not stated' };
  const pct = total != null && total > 0 ? Math.round((dollars / total) * 100) : null;
  const pctText = pct != null ? `${pct}%` : 'percent not stated';
  return { dollars, pct, label: `${pctText} (${formatUsd(dollars)})` };
}

function paymentRiskLabel(method: QuoteCheckAnswers['paymentMethod']): string {
  if (method === 'cash' || method === 'wire' || method === 'zelle') {
    return 'Cash, wire, or instant transfer — harder to dispute';
  }
  if (method === 'card') return 'Card — more room to dispute the charge';
  if (method === 'check') return 'Check — confirm it clears before load day';
  if (method === 'other') return 'Other payment method';
  return 'Payment method not stated';
}

function mostDueLabel(answers: QuoteCheckAnswers): string {
  const total = parseMoney(answers.estimatedTotal);
  if (answers.estimateType === 'non_binding' && answers.moveScope === 'interstate' && total != null && total > 0) {
    return `${formatUsd(Math.round(total * 1.1 * 100) / 100)} (110% interstate)`;
  }
  if (answers.estimateType === 'non_binding' && answers.moveScope === 'intrastate') {
    return 'State tariff/rules apply';
  }
  if (answers.estimateType === 'non_binding') {
    return 'Federal 110% not applied (interstate only)';
  }
  if (total != null && total > 0) return `${formatUsd(total)} written total`;
  return '—';
}

function sideSummary(label: 'A' | 'B', a: QuoteCheckAnswers): EstimateSideSummary {
  return {
    label,
    companyName: a.companyName.trim() || `Estimate ${label}`,
    usdot: a.usdot.replace(/\D/g, ''),
    price: parseMoney(a.estimatedTotal),
    cuFt: parsePositive(a.estimateCubicFeet),
    weightLbs: parsePositive(a.estimateWeightLbs),
    estimateType: labelEstimateType(a.estimateType),
    educational110: educational110(a),
  };
}

/**
 * Compare two completed estimate questionnaires.
 */
export function compareTwoEstimates(
  a: QuoteCheckAnswers,
  b: QuoteCheckAnswers,
  opts?: {
    userInventory?: UserInventoryTotals | null;
    useUserInventory?: boolean;
    inventoryConfirmation?: InventoryConfirmation;
    /** Exact USDOT/MC directory role. Wins over estimate wording. */
    directoryRoleA?: QuoteCheckDirectoryRole | null;
    directoryRoleB?: QuoteCheckDirectoryRole | null;
  }
): TwoEstimateCompareReport {
  const roleA = effectiveCompanyRole(a.companyRole, opts?.directoryRoleA);
  const roleB = effectiveCompanyRole(b.companyRole, opts?.directoryRoleB);
  const sideA = sideSummary('A', a);
  const sideB = sideSummary('B', b);
  const priceA = sideA.price;
  const priceB = sideB.price;

  let lowerSticker: 'A' | 'B' | 'tie' | 'unknown' = 'unknown';
  let absDiff: number | null = null;
  if (priceA != null && priceB != null) {
    absDiff = Math.round(Math.abs(priceA - priceB) * 100) / 100;
    if (priceA < priceB) lowerSticker = 'A';
    else if (priceB < priceA) lowerSticker = 'B';
    else lowerSticker = 'tie';
  }

  const snapshotLine =
    priceA != null && priceB != null
      ? lowerSticker === 'tie'
        ? `Sticker prices are the same (${formatUsd(priceA)}). Assumptions may still differ.`
        : `Estimate ${lowerSticker} is lower on sticker price by ${formatUsd(absDiff!)} (A ${formatUsd(priceA)} vs B ${formatUsd(priceB)}). Sticker price alone is not the full comparison.`
      : 'Enter totals for both estimates to compare sticker prices.';

  const matrix: CompareMatrixRow[] = [];
  const push = (
    id: string,
    label: string,
    valueA: string,
    valueB: string,
    opts?: { material?: boolean; note?: string; differs?: boolean }
  ) => {
    const differs = opts?.differs ?? valueA !== valueB;
    matrix.push({
      id,
      label,
      valueA,
      valueB,
      differs,
      material: Boolean(opts?.material && differs),
      note: opts?.note,
    });
  };

  push('company', 'Company name', sideA.companyName, sideB.companyName);
  push(
    'usdot',
    'USDOT',
    sideA.usdot || 'Not provided',
    sideB.usdot || 'Not provided',
    {
      material: !sideA.usdot || !sideB.usdot,
      note:
        !sideA.usdot || !sideB.usdot
          ? 'Missing USDOT on one or both estimates reduces identity clarity.'
          : undefined,
    }
  );
  push('role', 'Company type', labelStatedRole(roleA), labelStatedRole(roleB), {
    material:
      roleA !== roleB &&
      (roleA === 'broker' || roleB === 'broker' || roleA === 'both' || roleB === 'both'),
  });
  push('est_type', 'Estimate type', labelEstimateType(a.estimateType), labelEstimateType(b.estimateType), {
    material: a.estimateType !== b.estimateType,
    note: 'Binding vs non-binding changes price exposure if services or weight change.',
  });
  push(
    'price',
    'Sticker total',
    priceA != null ? formatUsd(priceA) : 'Not stated',
    priceB != null ? formatUsd(priceB) : 'Not stated',
    { material: false }
  );
  push(
    'cuft',
    'Cubic feet',
    sideA.cuFt != null ? `~${Math.round(sideA.cuFt).toLocaleString('en-US')}` : '—',
    sideB.cuFt != null ? `~${Math.round(sideB.cuFt).toLocaleString('en-US')}` : '—',
    {
      material: Boolean(
        sideA.cuFt != null &&
          sideB.cuFt != null &&
          (Math.abs(sideA.cuFt - sideB.cuFt) >= 80 ||
            Math.abs(sideA.cuFt - sideB.cuFt) / Math.max(sideA.cuFt, sideB.cuFt, 1) >= 0.12)
      ),
    }
  );
  push(
    'weight',
    'Weight (lbs)',
    sideA.weightLbs != null ? `~${sideA.weightLbs.toLocaleString('en-US')}` : '—',
    sideB.weightLbs != null ? `~${sideB.weightLbs.toLocaleString('en-US')}` : '—',
    {
      material: Boolean(
        sideA.weightLbs != null &&
          sideB.weightLbs != null &&
          (Math.abs(sideA.weightLbs - sideB.weightLbs) >= 600 ||
            Math.abs(sideA.weightLbs - sideB.weightLbs) /
              Math.max(sideA.weightLbs, sideB.weightLbs, 1) >=
              0.15)
      ),
    }
  );
  push('survey', 'Survey basis', labelSurvey(a.surveyBasis), labelSurvey(b.surveyBasis));
  push(
    'inv_detail',
    'Inventory detail',
    labelInventory(a.inventoryDetail),
    labelInventory(b.inventoryDetail),
    {
      material:
        a.inventoryDetail !== b.inventoryDetail &&
        (a.inventoryDetail === 'little_or_none' || b.inventoryDetail === 'little_or_none'),
    }
  );
  push(
    'packing',
    'Packing included',
    labelYesNo(a.packingIncluded),
    labelYesNo(b.packingIncluded),
    {
      material:
        a.packingIncluded !== b.packingIncluded &&
        (a.packingIncluded === 'yes' || b.packingIncluded === 'yes'),
    }
  );
  push('shuttle', 'Shuttle mentioned', labelYesNo(a.shuttleMentioned), labelYesNo(b.shuttleMentioned));
  push('storage', 'Storage mentioned', labelYesNo(a.storageMentioned), labelYesNo(b.storageMentioned));
  push('valuation', 'Valuation', labelValuation(a.valuation), labelValuation(b.valuation), {
    material: a.valuation !== b.valuation,
  });
  push('deposit', 'Deposit / payment', labelDeposit(a), labelDeposit(b));
  const rateA = sideA.price != null && sideA.cuFt != null ? sideA.price / sideA.cuFt : null;
  const rateB = sideB.price != null && sideB.cuFt != null ? sideB.price / sideB.cuFt : null;
  push(
    'price_per_cuft',
    'Price per cubic foot',
    perCubicFootLabel(sideA.price, sideA.cuFt),
    perCubicFootLabel(sideB.price, sideB.cuFt),
    {
      material: Boolean(
        rateA != null && rateB != null && Math.abs(rateA - rateB) / Math.max(rateA, rateB, 1) >= 0.08
      ),
      note: 'Dollars on the estimate divided by the cubic feet on that estimate.',
    }
  );
  const depositA = depositParts(a);
  const depositB = depositParts(b);
  const upfrontGap =
    depositA.dollars != null && depositB.dollars != null
      ? Math.round(Math.abs(depositA.dollars - depositB.dollars) * 100) / 100
      : null;
  push('deposit_gap', 'Deposit % and upfront dollars', depositA.label, depositB.label, {
    material: Boolean(
      (depositA.pct != null && depositA.pct >= 30) ||
        (depositB.pct != null && depositB.pct >= 30) ||
        (upfrontGap != null && upfrontGap >= 200)
    ),
    note: upfrontGap != null ? `Upfront dollar gap: ${formatUsd(upfrontGap)}.` : undefined,
  });
  push(
    'payment_risk',
    'Payment method risk',
    paymentRiskLabel(a.paymentMethod),
    paymentRiskLabel(b.paymentMethod),
    {
      material:
        (a.paymentMethod === 'cash' || a.paymentMethod === 'wire' || a.paymentMethod === 'zelle') !==
        (b.paymentMethod === 'cash' || b.paymentMethod === 'wire' || b.paymentMethod === 'zelle'),
      note: 'Upfront risk and payment-dispute leverage. Not a federal cap.',
    }
  );
  push('most_due', 'Most due at delivery', mostDueLabel(a), mostDueLabel(b), {
    material: mostDueLabel(a) !== mostDueLabel(b),
    note: 'The federal 110% rule (49 CFR Part 375) is applied only to an interstate non-binding estimate. A same-state move follows state tariff or rules.',
  });

  const callouts: CompareCallout[] = [];

  if (lowerSticker === 'A' || lowerSticker === 'B') {
    const cheaper = lowerSticker;
    const other = cheaper === 'A' ? 'B' : 'A';
    const cheapCu = cheaper === 'A' ? sideA.cuFt : sideB.cuFt;
    const otherCu = other === 'A' ? sideA.cuFt : sideB.cuFt;
    if (
      cheapCu != null &&
      otherCu != null &&
      cheapCu < otherCu &&
      (otherCu - cheapCu >= 80 || (otherCu - cheapCu) / Math.max(otherCu, 1) >= 0.12)
    ) {
      callouts.push({
        id: 'cheaper-less-volume',
        severity: 'review',
        title: `Estimate ${cheaper} is lower on sticker price but assumes less volume`,
        body: `Estimate ${cheaper} (~${Math.round(cheapCu).toLocaleString('en-US')} cu. ft.) is cheaper on sticker price than ${other} (~${Math.round(otherCu).toLocaleString('en-US')} cu. ft.). Compare inventories item-by-item — a lower price can reflect a smaller assumed shipment, not a better offer.`,
      });
    } else {
      callouts.push({
        id: 'sticker-only',
        severity: 'info',
        title: `Estimate ${cheaper} is lower on sticker price only`,
        body: snapshotLine + ' Check estimate type, packing, valuation, and volume before treating it as better value.',
      });
    }
  }

  if (a.estimateType !== b.estimateType) {
    callouts.push({
      id: 'type-diff',
      severity: 'review',
      title: 'Estimate types differ',
      body: `A is “${labelEstimateType(a.estimateType)}”; B is “${labelEstimateType(b.estimateType)}”. Binding vs non-binding vs NTE changes what happens if weight or services change.`,
    });
  }

  if (a.estimateType === 'non_binding' && sideA.educational110 != null) {
    callouts.push({
      id: 'a-110',
      severity: 'info',
      title: `Most you can be required to pay at delivery for A: ${formatUsd(sideA.educational110)}`,
      body: `Estimate A is non-binding. Under federal rules for interstate moves (49 CFR 375.405), the mover can't require more than 110% of the estimate (${formatUsd(sideA.educational110)}) at delivery. Limited extra charges for "impracticable operations" can add up to 15% of other charges due at delivery. Anything above that is billed later.`,
    });
  }
  if (b.estimateType === 'non_binding' && sideB.educational110 != null) {
    callouts.push({
      id: 'b-110',
      severity: 'info',
      title: `Most you can be required to pay at delivery for B: ${formatUsd(sideB.educational110)}`,
      body: `Estimate B is non-binding. Under federal rules for interstate moves (49 CFR 375.405), the mover can't require more than 110% of the estimate (${formatUsd(sideB.educational110)}) at delivery. Limited extra charges for "impracticable operations" can add up to 15% of other charges due at delivery. Anything above that is billed later.`,
    });
  }
  if (a.estimateType === 'non_binding' && a.moveScope === 'intrastate') {
    callouts.push({
      id: 'a-state-rules',
      severity: 'info',
      title: 'Estimate A is a same-state move',
      body: 'The federal 110% rule in 49 CFR Part 375 applies to interstate non-binding moves. State tariff or rules apply to Estimate A instead.',
    });
  }
  if (b.estimateType === 'non_binding' && b.moveScope === 'intrastate') {
    callouts.push({
      id: 'b-state-rules',
      severity: 'info',
      title: 'Estimate B is a same-state move',
      body: 'The federal 110% rule in 49 CFR Part 375 applies to interstate non-binding moves. State tariff or rules apply to Estimate B instead.',
    });
  }

  const aHasDot = Boolean(sideA.usdot);
  const bHasDot = Boolean(sideB.usdot);
  if (aHasDot !== bHasDot) {
    callouts.push({
      id: 'usdot-one-side',
      severity: 'review',
      title: 'Only one estimate identifies a USDOT number',
      body: aHasDot
        ? 'Estimate A includes a USDOT; B does not. Verify the A number and request B’s USDOT before comparing identity apples-to-apples.'
        : 'Estimate B includes a USDOT; A does not. Verify the B number and request A’s USDOT before comparing identity apples-to-apples.',
    });
  }

  if (
    (a.packingIncluded === 'yes' && b.packingIncluded !== 'yes') ||
    (b.packingIncluded === 'yes' && a.packingIncluded !== 'yes')
  ) {
    const withPack = a.packingIncluded === 'yes' ? 'A' : 'B';
    const without = withPack === 'A' ? 'B' : 'A';
    callouts.push({
      id: 'packing-diff',
      severity: 'review',
      title: `Estimate ${withPack} includes packing; ${without} does not (or is unclear)`,
      body:
        priceA != null && priceB != null
          ? `Estimate ${withPack} may cost more because packing is included. Sticker price is not comparable without normalizing packing and materials.`
          : 'Normalize packing scope before treating either total as the better deal.',
    });
  }

  if (a.valuation !== b.valuation && (a.valuation !== 'unclear' || b.valuation !== 'unclear')) {
    callouts.push({
      id: 'val-diff',
      severity: 'review',
      title: 'Valuation options differ',
      body: `A: ${labelValuation(a.valuation)}. B: ${labelValuation(b.valuation)}. Released value vs Full Value Protection changes loss/damage exposure — not a quality score of the mover.`,
    });
  }

  pushDirectoryRoleCallout(callouts, 'A', opts?.directoryRoleA);
  pushDirectoryRoleCallout(callouts, 'B', opts?.directoryRoleB);

  // Inventory baseline
  const useInv = opts?.useUserInventory !== false;
  const userInv = opts?.userInventory ?? null;
  const confirmation =
    opts?.inventoryConfirmation ?? defaultInventoryConfirmation(useInv ? userInv : null);
  const compareSide = (answers: QuoteCheckAnswers) =>
    useInv && userInv
      ? compareInventoryToEstimate({
          estimateCubicFeet: answers.estimateCubicFeet,
          estimateWeightLbs: answers.estimateWeightLbs,
          userInventory: userInv,
          useUserInventory: true,
          confirmation,
        })
      : null;
  const againstA = compareSide(a);
  const againstB = compareSide(b);

  let fartherFromInventory: 'A' | 'B' | 'tie' | 'unknown' = 'unknown';
  let inventoryLine: string | null = null;
  if (againstA && againstB && userInv) {
    if (confirmation !== 'yes') {
      const caution = againstA.looksIncompleteOrOld ? ' This inventory looks incomplete or old.' : '';
      inventoryLine = `${againstA.prompt ?? againstA.headline}${caution}`;
    } else {
      const score = (c: InventoryComparison): number | null => {
        if (c.pctDiffCuFt != null) return Math.abs(c.pctDiffCuFt);
        if (c.pctDiffLbs != null) return Math.abs(c.pctDiffLbs);
        return null;
      };
      const sa = score(againstA);
      const sb = score(againstB);
      if (sa != null && sb != null) {
        if (sa > sb + 2) fartherFromInventory = 'A';
        else if (sb > sa + 2) fartherFromInventory = 'B';
        else fartherFromInventory = 'tie';
        inventoryLine = `Your inventory baseline is ~${Math.round(userInv.cubicFeet).toLocaleString('en-US')} cu. ft. Estimate A is ${againstA.status.replace(/_/g, ' ')}; B is ${againstB.status.replace(/_/g, ' ')}.${
          fartherFromInventory === 'A' || fartherFromInventory === 'B'
            ? ` Estimate ${fartherFromInventory} is farther from your inventory baseline.`
            : ' Both are similarly close (or similarly far) from your inventory.'
        }`;
        if (fartherFromInventory === 'A' || fartherFromInventory === 'B') {
          callouts.push({
            id: 'inv-farther',
            severity: 'review',
            title: `Estimate ${fartherFromInventory} is farther from your MoveTrustHub inventory`,
            body: inventoryLine,
          });
        }
      } else {
        inventoryLine =
          'Enter cubic feet or weight on both estimates to compare each against your saved inventory.';
      }
    }
  } else if (userInv) {
    inventoryLine = `Inventory on this device: ~${Math.round(userInv.cubicFeet).toLocaleString('en-US')} cu. ft. Add estimate volume/weight on A and B to compare each against this baseline.`;
  } else {
    inventoryLine = null;
  }

  if (callouts.length === 0) {
    callouts.push({
      id: 'generic',
      severity: 'info',
      title: 'Review the matrix for assumption gaps',
      body: 'Sticker price is only one row. Check estimate type, volume, packing, valuation, and USDOT before deciding which document better matches the move you need.',
    });
  }

  const questions = buildCompareQuestions(a, b, matrix, fartherFromInventory);
  const tradeoffSummary = buildCompareTradeoffParagraph(a, b, {
    directoryRoleA: opts?.directoryRoleA,
    directoryRoleB: opts?.directoryRoleB,
  });

  return {
    sideA,
    sideB,
    price: {
      priceA,
      priceB,
      absDiff,
      lowerSticker,
      snapshotLine,
    },
    callouts,
    matrix,
    inventory: {
      againstA,
      againstB,
      fartherFromInventory,
      inventoryLine,
    },
    questions,
    educationalDisclaimer:
      'Research comparison only — not an endorsement and not legal advice. The rows are estimate math and public-record facts. You decide what to verify.',
    tradeoffSummary,
  };
}

function paymentWords(method: QuoteCheckAnswers['paymentMethod']): string {
  if (method === 'cash' || method === 'wire' || method === 'zelle') return 'cash, wire, or instant transfer';
  if (method === 'card') return 'a card';
  if (method === 'check') return 'a check';
  return 'a payment method that was not stated';
}

function capSentence(answers: QuoteCheckAnswers, label: 'A' | 'B'): string {
  const total = parseMoney(answers.estimatedTotal);
  if (answers.estimateType === 'non_binding' && answers.moveScope === 'interstate' && total != null && total > 0) {
    const cap = Math.round(total * 1.1 * 100) / 100;
    return `${label} is a non-binding interstate estimate. Under 49 CFR 375.405, the mover cannot require more than 110% of the estimate (${formatUsd(cap)}) at delivery.`;
  }
  if (answers.estimateType === 'non_binding' && answers.moveScope === 'intrastate') {
    return `${label} is a non-binding same-state estimate. The federal 110% rule is not applied. State tariff or rules apply instead.`;
  }
  if (answers.estimateType === 'non_binding') {
    return `${label} is non-binding, and the move was not identified as interstate, so the federal 110% figure is not applied.`;
  }
  if (answers.estimateType === 'binding' || answers.estimateType === 'binding_nte') {
    return `${label} is ${labelEstimateType(answers.estimateType).toLowerCase()}, so the federal 110% delivery figure is not applied.`;
  }
  return `${label} does not state an estimate type, so a federal 110% figure is not applied.`;
}

function pushDirectoryRoleCallout(
  callouts: CompareCallout[],
  label: 'A' | 'B',
  directory: QuoteCheckDirectoryRole | null | undefined
) {
  if (directory === 'broker') {
    callouts.push({
      id: `${label.toLowerCase()}-fmcsa-broker`,
      severity: 'review',
      title: `FMCSA lists Estimate ${label} as a broker`,
      body: "A broker books the move and hires a separate company to haul it. Ask for the carrier's name, USDOT and MC, and whether that carrier agreed in writing to honor this estimate.",
    });
  } else if (directory === 'both') {
    callouts.push({
      id: `${label.toLowerCase()}-fmcsa-both`,
      severity: 'review',
      title: `Estimate ${label} holds both carrier and broker authority`,
      body: 'Ask which authority applies to this move and who will haul the goods.',
    });
  } else if (directory === 'carrier') {
    callouts.push({
      id: `${label.toLowerCase()}-fmcsa-carrier`,
      severity: 'info',
      title: `FMCSA lists Estimate ${label} as a carrier`,
      body: 'Confirm in writing that this company will haul the load with its own crew.',
    });
  }
}

export function buildCompareTradeoffParagraph(
  a: QuoteCheckAnswers,
  b: QuoteCheckAnswers,
  roles?: {
    directoryRoleA?: QuoteCheckDirectoryRole | null;
    directoryRoleB?: QuoteCheckDirectoryRole | null;
  }
): string {
  const sentences: string[] = [];
  const priceA = parseMoney(a.estimatedTotal);
  const priceB = parseMoney(b.estimatedTotal);
  const cuA = parsePositive(a.estimateCubicFeet);
  const cuB = parsePositive(b.estimateCubicFeet);
  const rateA = priceA != null && cuA != null ? priceA / cuA : null;
  const rateB = priceB != null && cuB != null ? priceB / cuB : null;

  if (rateA != null && priceA != null && cuA != null) {
    sentences.push(
      `Estimate A is ${formatUsd(rateA)} per cubic foot (${formatUsd(priceA)} for ${Math.round(cuA).toLocaleString('en-US')} cu ft).`
    );
  }
  if (rateB != null && priceB != null && cuB != null) {
    sentences.push(
      `Estimate B is ${formatUsd(rateB)} per cubic foot (${formatUsd(priceB)} for ${Math.round(cuB).toLocaleString('en-US')} cu ft).`
    );
  }
  if (rateA != null && rateB != null && cuA != null && cuB != null) {
    const larger = Math.max(cuA, cuB);
    sentences.push(
      `At the larger volume of ${Math.round(larger).toLocaleString('en-US')} cu ft, A's rate implies ${formatUsd(rateA * larger)} and B's rate implies ${formatUsd(rateB * larger)} before other charges.`
    );
  }

  const depA = depositParts(a);
  const depB = depositParts(b);
  if (depA.dollars != null && depB.dollars != null) {
    sentences.push(
      `A asks for ${formatUsd(depA.dollars)} up front${depA.pct != null ? ` (${depA.pct}%)` : ''}. B asks for ${formatUsd(depB.dollars)} up front${depB.pct != null ? ` (${depB.pct}%)` : ''}.`
    );
  }
  if (depA.dollars != null || depB.dollars != null) {
    sentences.push(
      `A collects that deposit by ${paymentWords(a.paymentMethod)}. B collects that deposit by ${paymentWords(b.paymentMethod)}. Cash, wire, or instant transfer is paid before the move and is harder to dispute. A card charge leaves more payment-dispute leverage with the card issuer. That difference is upfront risk and dispute leverage. It is not a federal payment cap.`
    );
  }
  sentences.push(
    roleSentence('A', effectiveCompanyRole(a.companyRole, roles?.directoryRoleA))
  );
  sentences.push(
    roleSentence('B', effectiveCompanyRole(b.companyRole, roles?.directoryRoleB))
  );
  sentences.push(capSentence(a, 'A'));
  sentences.push(capSentence(b, 'B'));
  return sentences.join(' ');
}

function buildCompareQuestions(
  a: QuoteCheckAnswers,
  b: QuoteCheckAnswers,
  matrix: CompareMatrixRow[],
  farther: 'A' | 'B' | 'tie' | 'unknown'
): string[] {
  const qs: string[] = [];
  const byId = Object.fromEntries(matrix.map((r) => [r.id, r]));

  if (byId.est_type?.differs) {
    qs.push(
      'Can each company confirm in writing whether their estimate is binding, non-binding, or not-to-exceed, and point to where that appears on the document?'
    );
  }
  if (byId.cuft?.material || byId.weight?.material) {
    qs.push(
      'Please share the inventory list and cubic-foot (or weight) basis used for each estimate so I can reconcile the volume difference between A and B.'
    );
  }
  if (byId.packing?.material || byId.packing?.differs) {
    qs.push(
      'Is full packing included in the total, and which materials/labor are extra, on each estimate?'
    );
  }
  if (byId.usdot?.differs || byId.usdot?.material) {
    qs.push(
      'What is the USDOT (and transporting carrier, if you are a broker) that will appear on my bill of lading for each estimate?'
    );
  }
  if (byId.valuation?.differs) {
    qs.push(
      'Which valuation option is selected on each estimate (Released Value vs Full Value Protection), and what deductible applies?'
    );
  }
  if (byId.deposit?.differs) {
    qs.push(
      'What is the deposit amount, payment method, refund policy, and when is the balance due on each estimate?'
    );
  }
  if (farther === 'A' || farther === 'B') {
    qs.push(
      `Estimate ${farther} looks farther from my own inventory totals — can you confirm every major item is listed and the survey basis used?`
    );
  }
  if (qs.length < 5) {
    qs.push('Which accessorials (stairs, long carry, shuttle, storage) are included vs extra on each estimate?');
  }
  if (qs.length < 6) {
    qs.push('Will I receive a bill of lading before loading, and who is the named motor carrier on it for each option?');
  }
  return qs.slice(0, 8);
}

/** Session key to hand Estimate A from single-quote report into compare flow */
export const COMPARE_HANDOFF_KEY = 'mth-quote-check-compare-a-v1';

export function saveCompareHandoffA(answers: QuoteCheckAnswers): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(COMPARE_HANDOFF_KEY, JSON.stringify(answers));
  } catch {
    /* ignore */
  }
}

export function loadCompareHandoffA(): QuoteCheckAnswers | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(COMPARE_HANDOFF_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as QuoteCheckAnswers;
  } catch {
    return null;
  }
}

export function clearCompareHandoffA(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(COMPARE_HANDOFF_KEY);
  } catch {
    /* ignore */
  }
}

export const COMPARE_DRAFT_KEY = 'mth-quote-check-compare-draft-v1';
export const COMPARE_DRAFT_CLEARED_EVENT = 'mth-quote-check-compare-draft-cleared';

export type CompareDraft = {
  phase: 'a' | 'b' | 'report';
  answersA: QuoteCheckAnswers;
  answersB: QuoteCheckAnswers;
};

/** This tab only. Answers, not the raw paste. Restores Back and refresh. */
export function saveCompareDraft(draft: CompareDraft): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(COMPARE_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* ignore */
  }
}

export function loadCompareDraft(): CompareDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(COMPARE_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CompareDraft>;
    if (!parsed || (parsed.phase !== 'a' && parsed.phase !== 'b' && parsed.phase !== 'report')) {
      return null;
    }
    if (!parsed.answersA || !parsed.answersB) return null;
    return {
      phase: parsed.phase,
      answersA: parsed.answersA,
      answersB: parsed.answersB,
    };
  } catch {
    return null;
  }
}

/** Sign-out and account switch. The open comparison screen listens and clears itself. */
export function clearCompareDraft(): void {
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(COMPARE_DRAFT_KEY);
    } catch {
      /* ignore */
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new Event(COMPARE_DRAFT_CLEARED_EVENT));
    } catch {
      /* ignore */
    }
  }
}
