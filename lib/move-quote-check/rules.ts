/**
 * Move Quote Check Phase 1 — deterministic rules engine.
 * No LLM. No SAFE/SCAM verdicts. Educational FMCSA-oriented framing only.
 */

import type {
  QuoteCheckAnswers,
  QuoteCheckFinding,
  QuoteCheckReport,
  QuoteCheckSection,
} from '@/lib/move-quote-check/types';
import { CONSUMER_QUESTIONS } from '@/lib/move-quote-check/consumer-questions';
import {
  compareInventoryToEstimate,
  defaultInventoryConfirmation,
  inventoryComparisonFindings,
  type InventoryConfirmation,
  type UserInventoryTotals,
} from '@/lib/move-quote-check/inventory-compare';
import type { AnswersWithClauses } from '@/lib/move-quote-check/paste-parse';
import { formatUsd } from '@/lib/move-quote-check/format-money';
import type { QuoteCheckDirectoryRole } from '@/lib/move-quote-check/directory-role';
import { applyDocumentTone, type DocumentRead } from '@/lib/move-quote-check/report-facts';
import { LBS_PER_CU_FT } from '@/lib/moving-calculator/estimates';

function parseMoney(raw: string): number | null {
  const n = Number(String(raw).replace(/[,$]/g, '').trim());
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

function digitsOnly(raw: string): string {
  return raw.replace(/\D/g, '');
}

function estimateTypeLabel(t: QuoteCheckAnswers['estimateType']): string {
  switch (t) {
    case 'binding':
      return 'Binding estimate';
    case 'non_binding':
      return 'Non-binding estimate';
    case 'binding_nte':
      return 'Binding not-to-exceed (or similar)';
    default:
      return 'Estimate type unclear / not stated';
  }
}

function finding(f: QuoteCheckFinding): QuoteCheckFinding {
  return f;
}

export type EvaluateQuoteCheckOptions = {
  userInventory?: UserInventoryTotals | null;
  useUserInventory?: boolean;
  /** Required before a saved list can raise a volume or weight finding. */
  inventoryConfirmation?: InventoryConfirmation;
  /** Role from the matched directory profile. Wins over estimate wording. */
  directoryRole?: QuoteCheckDirectoryRole | null;
  /** Public FMCSA facts from an exact USDOT or MC match. Omitted before lookup. */
  directoryRecord?: QuoteCheckDirectoryRecord | null;
  /** How much of a pasted or uploaded estimate could be read. Manual forms stay normal. */
  documentRead?: DocumentRead;
};

export type QuoteCheckDirectoryRecord = {
  matched: boolean;
  name?: string;
  authorityStatus?: string;
  complaintsLast12m?: number | null;
  complaintsLast36m?: number | null;
};

/**
 * Evaluate questionnaire answers → structured findings + educational math.
 */
export function evaluateQuoteCheck(
  answers: AnswersWithClauses,
  options?: EvaluateQuoteCheckOptions
): QuoteCheckReport {
  const findings: QuoteCheckFinding[] = [];
  const total = parseMoney(answers.estimatedTotal);
  const deposit = parseMoney(answers.depositAmount);
  const usdot = digitsOnly(answers.usdot);

  // —— Phase 3 inventory comparison (before summary counts) ——
  const inventory = options?.userInventory ?? null;
  const inventoryComparison = compareInventoryToEstimate({
    estimateCubicFeet: answers.estimateCubicFeet,
    estimateWeightLbs: answers.estimateWeightLbs,
    userInventory: inventory,
    useUserInventory: options?.useUserInventory !== false,
    confirmation: options?.inventoryConfirmation ?? defaultInventoryConfirmation(inventory),
  });
  findings.push(...inventoryComparisonFindings(inventoryComparison));

  const statedCuFt = parseMoney(answers.estimateCubicFeet);
  const statedWeight = parseMoney(answers.estimateWeightLbs);
  if (statedCuFt != null && statedCuFt > 0 && statedWeight != null && statedWeight > 0) {
    const implied = Math.round(statedCuFt * LBS_PER_CU_FT);
    const gap = Math.abs(statedWeight - implied);
    const pctGap = gap / Math.max(implied, statedWeight, 1);
    const cuLabel = Math.round(statedCuFt).toLocaleString('en-US');
    const wtLabel = Math.round(statedWeight).toLocaleString('en-US');
    if (pctGap >= 0.25 && gap >= 500) {
      findings.push(
        finding({
          id: 'vol-weight-inconsistent',
          family: 'inventory',
          severity: 'review',
          status: 'needs_review',
          title: 'Stated volume and weight do not line up',
          explanation: `The estimate states about ${cuLabel} cu. ft. and ${wtLabel} lbs. At the planning factor of ${LBS_PER_CU_FT} lb per cu. ft., ${cuLabel} cu. ft. is about ${implied.toLocaleString('en-US')} lbs. The stated weight differs by about ${Math.round(pctGap * 100)}%. This is a document check, not a price score and not a scam verdict.`,
          action:
            'Ask the company which figure the price uses, and for the inventory list behind both numbers, before you sign or pay.',
          citation:
            'Household-goods planning density (7 lb per cu. ft.) — educational comparison only, not a legal standard.',
        })
      );
    } else {
      findings.push(
        finding({
          id: 'vol-weight-read',
          family: 'inventory',
          severity: 'info',
          status: 'present',
          title: `Estimate states about ${cuLabel} cu. ft. and ${wtLabel} lbs`,
          explanation: `Those figures were read from the estimate. At ${LBS_PER_CU_FT} lb per cu. ft. they are in a similar range. Still confirm the inventory list. This is not a price score.`,
          action: 'Compare the stated volume and weight with your own item list.',
          citation: 'Figures read from the written estimate — educational only.',
        })
      );
    }
  } else if (statedCuFt != null && statedCuFt > 0) {
    findings.push(
      finding({
        id: 'vol-read',
        family: 'inventory',
        severity: 'info',
        status: 'present',
        title: `Estimate states about ${Math.round(statedCuFt).toLocaleString('en-US')} cu. ft.`,
        explanation:
          'A volume figure was read from the estimate. Weight was not stated beside it, so the two figures cannot be compared.',
        action: 'Ask for the weight basis that goes with this volume.',
        citation: 'Figure read from the written estimate — educational only.',
      })
    );
  } else if (statedWeight != null && statedWeight > 0) {
    findings.push(
      finding({
        id: 'weight-read',
        family: 'inventory',
        severity: 'info',
        status: 'present',
        title: `Estimate states about ${Math.round(statedWeight).toLocaleString('en-US')} lbs`,
        explanation:
          'A weight figure was read from the estimate. Volume was not stated beside it, so the two figures cannot be compared.',
        action: 'Ask for the cubic feet that go with this weight.',
        citation: 'Figure read from the written estimate — educational only.',
      })
    );
  }

  // —— A. Estimate type / exposure ——
  if (answers.estimateType === 'non_binding') {
    findings.push(
      finding({
        id: 'est-non-binding',
        family: 'estimate_type',
        severity: 'review',
        status: 'needs_review',
        title: 'Non-binding estimate — charges can change',
        explanation:
          'A non-binding estimate is not a guaranteed price. Final charges may differ after the inventory is verified at pickup. Federal consumer-protection materials for household goods moves discuss how non-binding estimates work and limits on what a carrier may demand before unloading in certain situations.',
        action:
          'Confirm in writing what happens if the shipment weighs more or costs more than estimated, and what you must pay before delivery is released.',
        citation:
          'FMCSA household goods consumer-protection concepts (estimate types; non-binding estimates) — educational context, not legal advice.',
      })
    );
  } else if (answers.estimateType === 'binding') {
    findings.push(
      finding({
        id: 'est-binding',
        family: 'estimate_type',
        severity: 'info',
        status: 'present',
        title: 'Binding estimate indicated',
        explanation:
          'A binding estimate generally means the price is set based on the estimate terms (subject to the written agreement and any allowed changes). Still read exclusions, accessorials, and valuation carefully.',
        action: 'Verify the estimate is labeled binding and matches the inventory you expect to ship.',
        citation: 'FMCSA household goods estimate-type concepts — educational only.',
      })
    );
  } else if (answers.estimateType === 'binding_nte') {
    findings.push(
      finding({
        id: 'est-nte',
        family: 'estimate_type',
        severity: 'info',
        status: 'present',
        title: 'Binding not-to-exceed (or similar) indicated',
        explanation:
          'Not-to-exceed style estimates cap the amount under stated conditions. Confirm what can still increase the price (extra stops, stairs, storage, packing changes).',
        action: 'Ask which accessorials are included in the not-to-exceed amount and which are extra.',
        citation: 'FMCSA household goods estimate-type concepts — educational only.',
      })
    );
  } else {
    findings.push(
      finding({
        id: 'est-unclear',
        family: 'estimate_type',
        severity: 'review',
        status: 'missing_unclear',
        title: 'Estimate type not clear on the document',
        explanation:
          'Whether an estimate is binding, non-binding, or not-to-exceed changes your exposure if the final weight or services differ. If the document does not state the type clearly, you cannot evaluate price risk.',
        action:
          'Ask the company to state the estimate type in writing before you sign or pay a deposit.',
        citation: 'FMCSA household goods estimate-type concepts — educational only.',
      })
    );
  }

  let exposureNote: QuoteCheckReport['exposureNote'] = null;
  if (
    answers.estimateType === 'non_binding' &&
    total != null &&
    total > 0 &&
    answers.moveScope === 'interstate'
  ) {
    const cap = Math.round(total * 1.1 * 100) / 100;
    exposureNote = {
      estimatedTotal: total,
      educationalMaxAtDelivery: cap,
      explanation: `This is a non-binding estimate. Under federal rules for interstate moves (49 CFR 375.405), the mover can't require more than 110% of the estimate (${formatUsd(cap)}) at delivery. Limited extra charges for "impracticable operations" can add up to 15% of other charges due at delivery. Anything above that is billed later. Get the mover's delivery payment terms in writing.`,
    };
    findings.push(
      finding({
        id: 'est-110-context',
        family: 'estimate_type',
        severity: 'info',
        status: 'present',
        title: `Most you can be required to pay at delivery: ${formatUsd(cap)}`,
        explanation: `This is a non-binding estimate. Under federal rules for interstate moves (49 CFR 375.405), the mover can't require more than 110% of the estimate (${formatUsd(cap)}) at delivery. Limited extra charges for "impracticable operations" can add up to 15% of other charges due at delivery. Anything above that is billed later. Get the mover's delivery payment terms in writing.`,
        action:
          'Ask the mover for the written delivery payment terms, including any impracticable-operations charges.',
        citation: '49 CFR 375.405 — educational summary, not legal advice.',
      })
    );
  } else if (
    answers.estimateType === 'non_binding' &&
    total != null &&
    total > 0 &&
    answers.moveScope === 'intrastate'
  ) {
    findings.push(
      finding({
        id: 'est-state-rules',
        family: 'estimate_type',
        severity: 'info',
        status: 'present',
        title: 'Same-state move: state tariff or rules apply',
        explanation:
          'This estimate is non-binding and the pickup and delivery are in the same state. The federal 110% rule in 49 CFR Part 375 applies to interstate moves. State tariff or rules apply instead. This check does not calculate a federal delivery cap for a same-state move.',
        action: 'Ask which state tariff or rule sets what you must pay before unloading.',
        citation: '49 CFR Part 375 applies to interstate household-goods moves — educational only.',
      })
    );
  }

  const cubicFeet = parseMoney(answers.estimateCubicFeet);
  if (total != null && total > 0 && cubicFeet != null && cubicFeet > 0) {
    const perFoot = total / cubicFeet;
    findings.push(
      finding({
        id: 'price-per-cuft',
        family: 'estimate_type',
        severity: 'info',
        status: 'present',
        title: `Price per cubic foot: ${formatUsd(perFoot)}`,
        explanation: `${formatUsd(total)} divided by ${Math.round(cubicFeet).toLocaleString('en-US')} cubic feet is ${formatUsd(perFoot)} per cubic foot. This is arithmetic from the estimate. It is not a price score and not a market comparison.`,
        action: 'Compare this rate only with another estimate that lists cubic feet for the same goods.',
        citation: 'Figure read from the written estimate — educational only.',
      })
    );
  }
  findings.push(
    finding({
      id: 'price-scope',
      family: 'estimate_type',
      severity: 'info',
      status: answers.extraFeesNoted === 'yes' ? 'needs_review' : 'present',
      title: 'Included and excluded services',
      explanation: scopeExplanation(answers),
      action: 'Ask for a written list of services inside the total and services billed extra.',
      citation: 'Services named on the written estimate — educational only.',
    })
  );

  if (answers.shuttleExcluded === 'yes') {
    findings.push(
      finding({
        id: 'scope-shuttle-extra',
        family: 'estimate_type',
        severity: 'review',
        status: 'needs_review',
        title: 'Shuttle service can be billed as an extra',
        explanation:
          'A shuttle is a smaller truck used when the moving truck cannot reach your home. The estimate leaves it out of the total or bills it separately, so the charge can show up at delivery.',
        action:
          'Ask: "Can your truck reach both homes, and what will a shuttle cost if it cannot?" Get the shuttle price in writing.',
        citation: 'Services named on the written estimate — educational only.',
      })
    );
  }

  // —— B. Company identity ——
  if (!usdot || usdot.length < 5) {
    findings.push(
      finding({
        id: 'id-missing-usdot',
        family: 'identity',
        severity: 'high',
        status: 'missing_unclear',
        title: 'USDOT number missing or incomplete on the estimate',
        explanation:
          'Interstate household goods movers generally operate under federal authority identified by a USDOT number. If the estimate does not show a verifiable USDOT, you cannot easily match the paper to public FMCSA records.',
        action:
          'Ask for the USDOT (and MC if used) that will appear on the bill of lading, then verify it on FMCSA SAFER / Move Trust Hub Verify DOT before paying a deposit.',
        citation: 'FMCSA registration / authority concepts — educational only.',
      })
    );
  } else {
    findings.push(
      finding({
        id: 'id-usdot-present',
        family: 'identity',
        severity: 'info',
        status: 'present',
        title: 'USDOT number provided — verify before you pay',
        explanation:
          'A USDOT on the estimate is a starting point. Confirm the legal name and authority status match the company you are dealing with.',
        action: 'Run Verify DOT with this number and compare the legal name to the estimate.',
        citation: 'FMCSA SAFER / company snapshot — public records.',
      })
    );
  }

  const directoryRole = options?.directoryRole ?? null;
  const wordingPhrase = answers.brokerWordingPhrase?.trim() ?? '';
  if (directoryRole === 'broker') {
    findings.push(
      finding({
        id: 'id-fmcsa-broker',
        family: 'identity',
        severity: 'high',
        status: 'needs_review',
        title: 'FMCSA lists this company as a broker',
        explanation:
          "A broker books your move and hires a separate company to haul it. Before you pay, ask for the carrier's name, USDOT and MC, and whether that carrier agreed in writing to honor this estimate.",
        action:
          "Ask for the hauling carrier's name, USDOT and MC, and written confirmation that the carrier will honor this estimate.",
        citation: 'FMCSA broker authority on the matched directory profile — educational only, not a verdict.',
      })
    );
  } else if (directoryRole === 'both') {
    findings.push(
      finding({
        id: 'id-fmcsa-both',
        family: 'identity',
        severity: 'review',
        status: 'needs_review',
        title: 'This company holds both carrier and broker authority',
        explanation: 'Ask which one applies to your move and who will haul your goods.',
        action: 'Ask whether this move is under the carrier authority or the broker authority, and who will haul the load.',
        citation: 'FMCSA carrier and broker authority on the matched directory profile — educational only.',
      })
    );
  } else if (directoryRole === 'carrier') {
    findings.push(
      finding({
        id: 'id-fmcsa-carrier',
        family: 'identity',
        severity: 'info',
        status: 'present',
        title: 'FMCSA lists this company as a carrier',
        explanation: 'Confirm in writing that it will haul your load with its own crew.',
        action: 'Ask the company to confirm in writing that its own crew will haul this shipment.',
        citation: 'FMCSA carrier authority on the matched directory profile — educational only.',
      })
    );
  } else if (answers.companyRole === 'broker') {
    findings.push(
      finding({
        id: 'id-broker',
        family: 'identity',
        severity: 'high',
        status: 'needs_review',
        title: 'Broker indicated — transporting carrier may differ',
        explanation:
          'Brokers arrange transportation; they typically do not haul household goods as the motor carrier. Consumers should know the name and USDOT of the carrier that will actually transport the shipment.',
        action:
          'Ask for the transporting carrier’s legal name and USDOT in writing before load day, and verify that carrier separately.',
        citation: 'FMCSA broker vs carrier roles — educational only.',
      })
    );
  } else if (wordingPhrase) {
    findings.push(
      finding({
        id: 'id-broker-wording',
        family: 'identity',
        severity: 'review',
        status: 'needs_review',
        title: 'Wording suggests a broker arranges this move',
        explanation: `Phrases like "${wordingPhrase}" usually mean a broker will hand your move to another company. Ask who will haul your load, and get that carrier's USDOT before you pay.`,
        action: "Ask who will haul your load, and get that carrier's name, USDOT, and MC before you pay.",
        citation: 'Common broker wording on household-goods estimates — a question, not a verdict.',
      })
    );
  } else if (answers.companyRole === 'unclear') {
    findings.push(
      finding({
        id: 'id-role-unclear',
        family: 'identity',
        severity: 'review',
        status: 'missing_unclear',
        title: 'Company role unclear (mover vs broker)',
        explanation:
          'If you cannot tell whether the company is the motor carrier or a broker, responsibilities for pickup, delivery, and claims can be hard to track.',
        action: 'Ask them to state whether they are the carrier, a broker, or both — and who will haul the load.',
        citation: 'FMCSA broker vs carrier roles — educational only.',
      })
    );
  } else {
    findings.push(
      finding({
        id: 'id-carrier',
        family: 'identity',
        severity: 'info',
        status: 'present',
        title: 'Appears to identify as a mover/carrier',
        explanation:
          'Still confirm USDOT authority and that the bill of lading will be issued by the same entity.',
        action: 'Match legal name on the estimate to FMCSA records.',
        citation: 'FMCSA authority concepts — educational only.',
      })
    );
  }

  const directoryRecord = options?.directoryRecord;
  if (directoryRecord) {
    findings.push(
      finding({
        id: 'id-fmcsa-record',
        family: 'identity',
        severity: directoryRecord.matched ? 'info' : 'review',
        status: directoryRecord.matched ? 'present' : 'missing_unclear',
        title: directoryRecord.matched
          ? 'Public FMCSA record on file'
          : 'No verified FMCSA match on file',
        explanation: legitimateLead(answers, directoryRole, directoryRecord),
        action: directoryRecord.matched
          ? 'Open the FMCSA profile and confirm the legal name, authority, role, and complaint history match this estimate.'
          : 'Ask for the USDOT or MC that will appear on the bill of lading, then match that exact number.',
        citation: 'Public FMCSA record — identity, authority, role, and complaints only.',
      })
    );
  }

  // —— C. Survey ——
  if (answers.surveyWaived === 'yes') {
    findings.push(
      finding({
        id: 'survey-waived',
        family: 'survey',
        severity: 'review',
        status: 'needs_review',
        title: 'Physical in-home survey was waived',
        explanation:
          'The estimate says the physical survey is waived, so nobody from the mover checks your goods before pricing them. The price then rests on your own inventory, and items left off that list can be billed later. On interstate moves you may choose to waive the survey, but the waiver must be in writing and signed by you before loading.',
        action:
          'Ask: "What happens to the price if my inventory turns out to be incomplete?" Get the answer in writing, or ask for a survey before you pay.',
        citation: '49 CFR 375.401(a) (physical survey and written waiver, interstate moves) — educational summary, not legal advice.',
      })
    );
  } else if (answers.surveyBasis === 'phone_only') {
    findings.push(
      finding({
        id: 'survey-phone',
        family: 'survey',
        severity: 'review',
        status: 'needs_review',
        title: 'Phone-only / no physical or video survey',
        explanation:
          'Estimates based only on a phone conversation often miss volume, access, and packing needs — which can lead to revised charges later.',
        action: 'Request a virtual or in-home survey, or document inventory carefully yourself before signing.',
        citation: 'FMCSA estimate / survey best-practice concepts — educational only.',
      })
    );
  } else if (answers.surveyBasis === 'virtual' || answers.surveyBasis === 'in_home') {
    findings.push(
      finding({
        id: 'survey-done',
        family: 'survey',
        severity: 'info',
        status: 'present',
        title:
          answers.surveyBasis === 'in_home'
            ? 'In-home survey indicated'
            : 'Virtual/video survey indicated',
        explanation:
          'A documented survey generally supports a more complete inventory and estimate. Keep notes from the survey with your paperwork.',
        action: 'Confirm the estimate inventory matches what was surveyed.',
        citation: 'FMCSA estimate / survey concepts — educational only.',
      })
    );
  } else {
    findings.push(
      finding({
        id: 'survey-unsure',
        family: 'survey',
        severity: 'review',
        status: 'missing_unclear',
        title: 'Survey basis unclear',
        explanation: 'If you are unsure how the estimate was prepared, price confidence is lower.',
        action: 'Ask how the company measured volume and services (phone, video, or in-home).',
        citation: 'FMCSA estimate / survey concepts — educational only.',
      })
    );
  }

  // —— D. Inventory ——
  if (answers.itemizedInventoryMissing === 'yes') {
    findings.push(
      finding({
        id: 'inv-not-attached',
        family: 'inventory',
        severity: 'review',
        status: 'missing_unclear',
        title: 'No itemized inventory is attached',
        explanation:
          'The estimate says an itemized inventory is not attached. Without that list, added items or a different volume on load day can raise the price.',
        action: 'Ask for the itemized inventory before you book, and keep a copy of your own list.',
        citation: 'Household goods inventory practices — educational only.',
      })
    );
  } else if (answers.partialInventory === 'yes') {
    findings.push(
      finding({
        id: 'inv-partial',
        family: 'inventory',
        severity: 'review',
        status: 'needs_review',
        title: 'The inventory covers only some rooms',
        explanation:
          'The estimate has an inventory, but it lists only part of your home. Items in the rooms left out are not in the price basis, so they can be added and billed on load day.',
        action:
          'Ask: "Will you add the remaining rooms to the inventory and update the estimate before I sign?"',
        citation: 'Household goods inventory practices — educational only.',
      })
    );
  } else if (answers.inventoryDetail === 'little_or_none') {
    findings.push(
      finding({
        id: 'inv-thin',
        family: 'inventory',
        severity: 'review',
        status: 'missing_unclear',
        title: 'Little or no inventory detail on the estimate',
        explanation:
          'Without an itemized or documented inventory, disputes about what was agreed and what was shipped are harder to resolve.',
        action: 'Request a written inventory or complete your own item list before signing.',
        citation: 'Household goods inventory / documentation practices — educational only.',
      })
    );
  } else if (answers.inventoryDetail === 'room_or_volume') {
    findings.push(
      finding({
        id: 'inv-volume',
        family: 'inventory',
        severity: 'review',
        status: 'needs_review',
        title: 'Generic volume or room-level inventory only',
        explanation:
          'Room totals or cubic-foot guesses can undercount specialty items and packing. Useful as a start, but weaker than a line-item inventory.',
        action: 'Add major items in writing (pianos, safes, appliances) and confirm packing scope.',
        citation: 'Household goods inventory practices — educational only.',
      })
    );
  } else if (answers.inventoryDetail === 'itemized') {
    findings.push(
      finding({
        id: 'inv-itemized',
        family: 'inventory',
        severity: 'info',
        status: 'present',
        title: 'Itemized inventory indicated',
        explanation: 'Item-level detail supports clearer estimates and claim documentation.',
        action: 'Still review quantities and high-value items for accuracy.',
        citation: 'Household goods inventory practices — educational only.',
      })
    );
  } else {
    findings.push(
      finding({
        id: 'inv-unsure',
        family: 'inventory',
        severity: 'review',
        status: 'missing_unclear',
        title: 'Inventory detail unclear',
        explanation: 'Clarify what is listed before relying on the price.',
        action: 'Ask for the inventory attachment or schedule that supports the estimate total.',
        citation: 'Household goods inventory practices — educational only.',
      })
    );
  }

  // —— E. Deposit / payment ——
  if (deposit != null && total != null && total > 0) {
    const ratio = deposit / total;
    const pct = Math.round(ratio * 100);
    const amountLabel = formatUsd(deposit);
    const totalLabel = formatUsd(total);
    if (ratio > 0.3) {
      findings.push(
        finding({
          id: 'dep-large-pct',
          family: 'deposit',
          severity: 'high',
          status: 'needs_review',
          title: `Deposit ${amountLabel} is ${pct}% of the estimate`,
          explanation: `The estimate shows a deposit of ${amountLabel}, about ${pct}% of the ${totalLabel} total. A deposit above 30% of the written total is a gap to resolve before you pay. This is not a price score, not a scam verdict, and not a legal maximum.`,
          action:
            'Ask what the deposit covers, whether it is refundable, and when the rest is due — in writing.',
          citation:
            'Consumer warnings about large upfront deposits — educational patterns, not a statutory calculator.',
        })
      );
    } else if (ratio >= 0.2) {
      findings.push(
        finding({
          id: 'dep-elevated-pct',
          family: 'deposit',
          severity: 'review',
          status: 'needs_review',
          title: `Deposit ${amountLabel} is ${pct}% of the estimate`,
          explanation: `The estimate shows a deposit of ${amountLabel}, about ${pct}% of the ${totalLabel} total. A deposit of 20% or more of the written total deserves written terms before you pay. This is not a price score and not legal advice.`,
          action:
            'Ask what the deposit covers, whether it is refundable, and when the rest is due — in writing.',
          citation:
            'Consumer warnings about upfront deposits — educational patterns, not a statutory calculator.',
        })
      );
    } else if (deposit >= 1000) {
      findings.push(
        finding({
          id: 'dep-large-abs',
          family: 'deposit',
          severity: 'review',
          status: 'needs_review',
          title: 'Significant deposit amount entered',
          explanation:
            'Larger deposits deserve written terms (refund, cancellation, and who holds the money).',
          action: 'Get deposit terms in writing before you pay.',
          citation: 'Consumer deposit caution patterns — educational only.',
        })
      );
    }
  }

  if (
    answers.paymentMethod === 'cash' ||
    answers.paymentMethod === 'wire' ||
    answers.paymentMethod === 'zelle'
  ) {
    findings.push(
      finding({
        id: 'pay-pressure',
        family: 'deposit',
        severity: 'high',
        status: 'needs_review',
        title: 'Cash, wire, or instant-transfer style payment indicated',
        explanation:
          'Consumer protection materials often warn that pressure to pay large sums by cash, wire, or irreversible transfers can be harder to reverse if problems arise. This is a caution pattern — not a determination of wrongdoing.',
        action:
          'Prefer traceable payment methods stated in the written estimate, and avoid paying large sums before services are performed when you can negotiate safer terms.',
        citation:
          'FMCSA / consumer-protection style warnings on payment methods — educational only.',
      })
    );
  }

  const nonRefundableDays = Number(String(answers.depositNonRefundableWithinDays).replace(/\D/g, ''));
  if (Number.isFinite(nonRefundableDays) && nonRefundableDays > 0) {
    findings.push(
      finding({
        id: 'dep-nonrefundable-window',
        family: 'deposit',
        severity: 'review',
        status: 'needs_review',
        title: `Deposit is non-refundable within ${nonRefundableDays} days of the move date`,
        explanation: `The estimate says the deposit is non-refundable within ${nonRefundableDays} days of the move date. Cancel inside that window and the written terms keep the deposit.`,
        action: 'Get the refund and cancellation window in the agreement before you pay.',
        citation: 'Written deposit terms on the estimate — educational only.',
      })
    );
  } else if (answers.depositNonRefundable === 'yes') {
    findings.push(
      finding({
        id: 'dep-nonrefundable',
        family: 'deposit',
        severity: 'review',
        status: 'needs_review',
        title: 'Deposit is non-refundable',
        explanation:
          'The estimate says the deposit is non-refundable, so you may lose it if you cancel or change movers. It does not state how many days before the move that starts.',
        action:
          'Ask: "What are your refund and cancellation terms for the deposit?" Get them in writing before you pay.',
        citation: 'Written deposit terms on the estimate — educational only.',
      })
    );
  }

  if (answers.depositTiming === 'at_booking' || answers.depositTiming === 'before_load') {
    findings.push(
      finding({
        id: 'dep-timing',
        family: 'deposit',
        severity: 'info',
        status: 'needs_review',
        title: 'Deposit timing is before delivery',
        explanation:
          'Know what happens if the move is rescheduled or cancelled after the deposit is paid.',
        action: 'Request the refund/cancellation policy in writing.',
        citation: 'Consumer deposit caution patterns — educational only.',
      })
    );
  }

  // —— F. Valuation ——
  if (answers.valuation === 'released') {
    findings.push(
      finding({
        id: 'val-released',
        family: 'valuation',
        severity: 'review',
        status: 'needs_review',
        title: 'Released value protection indicated',
        explanation:
          'Released value is a minimal protection option (historically discussed as a limited per-pound amount unless you declare higher value). It is usually inexpensive but may not cover replacement cost of household goods.',
        action:
          'Confirm the valuation declaration on the estimate/BOL and whether Full Value Protection was offered in writing.',
        citation: 'FMCSA household goods valuation concepts — educational only.',
      })
    );
  } else if (answers.valuation === 'full_value') {
    findings.push(
      finding({
        id: 'val-fvp',
        family: 'valuation',
        severity: 'info',
        status: 'present',
        title: 'Full Value Protection indicated',
        explanation:
          'Full Value Protection generally provides broader coverage options for loss/damage subject to the contract, deductibles, and exceptions. Read the written terms carefully.',
        action: 'Confirm deductible, declared value, and excluded items on the written agreement.',
        citation: 'FMCSA household goods valuation concepts — educational only.',
      })
    );
  } else {
    findings.push(
      finding({
        id: 'val-unclear',
        family: 'valuation',
        severity: 'review',
        status: 'missing_unclear',
        title: 'Valuation / liability option unclear',
        explanation:
          'Valuation choice affects what happens if items are lost or damaged. If it is not selected clearly, you may default into limited protection without realizing it.',
        action: 'Ask which valuation option is selected and get the selection on the signed documents.',
        citation: 'FMCSA household goods valuation concepts — educational only.',
      })
    );
  }

  // —— G. Completeness ——
  if (answers.signedCustomer === 'no' || answers.signedCompany === 'no') {
    findings.push(
      finding({
        id: 'doc-unsigned',
        family: 'completeness',
        severity: 'review',
        status: 'missing_unclear',
        title: 'Signatures incomplete',
        explanation:
          'Unsigned estimates or missing company signatures can leave terms harder to enforce or clarify later.',
        action: 'Do not pay a deposit until required parties have signed the written estimate as required.',
        citation: 'Written estimate / agreement documentation practices — educational only.',
      })
    );
  }
  if (answers.datesPresent === 'no') {
    findings.push(
      finding({
        id: 'doc-dates',
        family: 'completeness',
        severity: 'review',
        status: 'missing_unclear',
        title: 'Dates missing on the estimate',
        explanation: 'Dates help establish when services and pricing were offered.',
        action: 'Request a dated written estimate.',
        citation: 'Written estimate documentation practices — educational only.',
      })
    );
  }
  if (answers.originDestinationPresent === 'no') {
    findings.push(
      finding({
        id: 'doc-od',
        family: 'completeness',
        severity: 'review',
        status: 'missing_unclear',
        title: 'Origin or destination not clearly present',
        explanation: 'Addresses (or clear city/state pairs) should appear so the scope of the move is unambiguous.',
        action: 'Add complete origin and destination to the written estimate before signing.',
        citation: 'Written estimate documentation practices — educational only.',
      })
    );
  }
  if (answers.rightsBookletReferenced === 'no') {
    findings.push(
      finding({
        id: 'doc-rights',
        family: 'completeness',
        severity: 'review',
        status: 'needs_review',
        title: 'Consumer rights booklet not referenced',
        explanation:
          'Interstate household goods movers are associated with providing consumer rights information (often discussed as a rights and responsibilities booklet). If nothing references it, ask for the current version.',
        action: 'Request the consumer rights materials before you sign or pay.',
        citation: 'FMCSA household goods consumer rights materials — educational only.',
      })
    );
  }
  if (answers.blankOrSubjectToChange === 'yes') {
    findings.push(
      finding({
        id: 'doc-open-ended',
        family: 'completeness',
        severity: 'high',
        status: 'needs_review',
        title: 'Open-ended or blank “subject to change” style language noticed',
        explanation:
          'Broad language that leaves major terms blank or indefinitely changeable can shift risk onto you after a deposit is paid. This is a documentation caution — not a verdict about the company.',
        action:
          'Ask for complete, specific terms (services, price basis, dates, valuation) before any payment.',
        citation: 'Written contract completeness practices — educational only.',
      })
    );
  }

  // Positive completeness when mostly yes
  if (
    answers.signedCustomer === 'yes' &&
    answers.signedCompany === 'yes' &&
    answers.datesPresent === 'yes' &&
    answers.originDestinationPresent === 'yes'
  ) {
    findings.push(
      finding({
        id: 'doc-complete-ish',
        family: 'completeness',
        severity: 'info',
        status: 'present',
        title: 'Core document fields look present',
        explanation:
          'Signatures, dates, and origin/destination appearing is a constructive completeness signal — still read price type, valuation, and inventory carefully.',
        action: 'Keep copies of everything you sign and pay against.',
        citation: 'Written estimate documentation practices — educational only.',
      })
    );
  }

  const highCount = findings.filter((f) => f.severity === 'high').length;
  const reviewCount = findings.filter((f) => f.severity === 'review').length;
  const infoCount = findings.filter((f) => f.severity === 'info').length;

  let summaryHeadline: string;
  let summaryBody: string;
  if (highCount >= 2 || (highCount >= 1 && reviewCount >= 3)) {
    summaryHeadline = 'Important gaps to resolve before paying a deposit';
    summaryBody =
      'Several high-priority documentation or identity items deserve attention. Resolve them in writing before you sign or send money. This is not a scam verdict and not legal advice.';
  } else if (highCount >= 1 || reviewCount >= 3) {
    summaryHeadline = 'Several items deserve review before signing';
    summaryBody =
      'Your answers flagged topics that commonly affect price exposure, identity verification, or documentation quality. Use the checklist and questions below with the company.';
  } else if (reviewCount >= 1) {
    summaryHeadline = 'A few items deserve a closer look';
    summaryBody =
      'Overall documentation may be usable, but at least one area should be clarified in writing before you commit.';
  } else {
    summaryHeadline = 'Looks relatively complete based on your answers';
    summaryBody =
      'Your answers suggest fewer structural gaps — still verify USDOT authority, read valuation and accessorials, and keep copies. Completeness is not an endorsement.';
  }

  const toned = applyDocumentTone(summaryHeadline, summaryBody, options?.documentRead, answers);
  summaryHeadline = toned.summaryHeadline;
  summaryBody = toned.summaryBody;

  const questions = buildQuestions(answers, findings, usdot, inventoryComparison.status);
  const verifyDotHref = usdot.length >= 5 ? `/verify-dot?q=${encodeURIComponent(usdot)}` : null;
  const sections = buildSections(
    answers,
    findings,
    questions,
    exposureNote,
    directoryRole,
    options?.directoryRecord ?? null
  );

  return {
    summaryHeadline,
    summaryBody,
    estimateTypeLabel: estimateTypeLabel(answers.estimateType),
    reviewCount,
    highCount,
    infoCount,
    findings,
    exposureNote,
    inventoryComparison,
    questions,
    verifyDotHref,
    sections,
  };
}

function buildQuestions(
  answers: QuoteCheckAnswers,
  findings: QuoteCheckFinding[],
  usdot: string,
  inventoryStatus?: string
): string[] {
  const qs: string[] = [];
  const ids = new Set(findings.map((f) => f.id));

  if (
    inventoryStatus === 'below' ||
    inventoryStatus === 'above' ||
    inventoryStatus === 'material_mismatch' ||
    inventoryStatus === 'moderate_mismatch' ||
    ids.has('inventory_below') ||
    ids.has('inventory_above') ||
    ids.has('inventory_material_mismatch') ||
    ids.has('inventory_moderate_mismatch')
  ) {
    qs.push(
      'Please confirm the cubic feet (or weight) basis for this estimate and share the inventory list used so I can compare it to my own item list.'
    );
  }

  if (ids.has('est-unclear') || ids.has('est-non-binding')) {
    qs.push(
      'Is this estimate binding, non-binding, or not-to-exceed — and where is that stated on the document?'
    );
  }
  if (ids.has('est-non-binding') || ids.has('est-110-context')) {
    qs.push(
      'If final charges exceed the non-binding estimate, how much must I pay before you unload, and what is your written policy?'
    );
  }
  if (ids.has('id-missing-usdot') || usdot) {
    qs.push(
      usdot
        ? `Please confirm USDOT ${usdot} is the authority that will appear on my bill of lading and matches the legal name on this estimate.`
        : 'What is the USDOT (and MC, if any) of the company that will transport my household goods?'
    );
  }
  if (
    ids.has('id-fmcsa-broker') ||
    ids.has('id-fmcsa-both') ||
    ids.has('id-broker') ||
    ids.has('id-broker-wording')
  ) {
    qs.unshift(
      'What is the name, USDOT and MC of the carrier that will haul my goods, and when will I know?',
      'Has that carrier agreed in writing to honor this estimate?'
    );
  } else if (ids.has('id-role-unclear')) {
    qs.push(
      'Are you the motor carrier or a broker? If a broker, what is the name and USDOT of the transporting carrier?'
    );
  }
  if (ids.has('survey-waived')) {
    qs.push(
      'The estimate waives the physical in-home survey. Can we schedule a survey before I pay, or will you lock the price to a written item list?'
    );
  } else if (ids.has('survey-phone') || ids.has('survey-unsure')) {
    qs.push('Can we complete a virtual or in-home survey so the inventory matches what I am shipping?');
  }
  if (ids.has('inv-not-attached')) {
    qs.push(
      'No itemized inventory is attached. Please send that list before I book, and tell me how the price changes if items are added on load day.'
    );
  } else if (ids.has('inv-partial')) {
    qs.push(
      'The inventory covers only some rooms. Will you add the remaining rooms and update the estimate before I sign?'
    );
  } else if (ids.has('inv-thin') || ids.has('inv-volume') || ids.has('inv-unsure')) {
    qs.push('Please provide an itemized inventory attachment that supports this estimate total.');
  }
  if (ids.has('scope-shuttle-extra')) {
    qs.push(
      'Can your truck reach both homes? If not, what will a shuttle cost, in writing?'
    );
  }
  if (ids.has('dep-nonrefundable-window')) {
    qs.push(
      `The deposit is non-refundable within ${answers.depositNonRefundableWithinDays || 'the stated'} days of the move date. What is refundable before that window, in writing?`
    );
  } else if (ids.has('dep-nonrefundable')) {
    qs.push('The deposit is non-refundable. What is refundable, and when, in writing?');
  }
  if (ids.has('dep-large-pct') || ids.has('dep-elevated-pct') || ids.has('dep-large-abs') || ids.has('pay-pressure')) {
    qs.push(
      'What payment methods do you accept, when is each payment due, and what is your written refund/cancellation policy for the deposit?'
    );
  }
  if (ids.has('val-unclear') || ids.has('val-released')) {
    qs.push(
      'Which valuation option is selected (Released Value vs Full Value Protection), and can you show the written selection and any deductible?'
    );
  }
  if (ids.has('doc-rights') || ids.has('doc-open-ended')) {
    qs.push(
      'Please provide the current household goods consumer rights materials and a complete, filled-in estimate with no open blanks on price or services.'
    );
  }

  // Always useful baseline questions (cap 8)
  if (qs.length < 5) {
    qs.push('Will I receive a bill of lading before loading, and who is the named carrier on it?');
  }
  if (qs.length < 6) {
    qs.push('Which accessorials (stairs, long carry, packing, storage) are included vs extra?');
  }

  return qs.slice(0, 10);
}

function scopeExplanation(answers: AnswersWithClauses): string {
  const packing =
    answers.packingIncluded === 'yes'
      ? 'Packing is included.'
      : answers.packingIncluded === 'no'
        ? 'Packing is not included.'
        : 'Packing is not stated as included or excluded.';
  const shuttle =
    answers.shuttleExcluded === 'yes'
      ? 'Shuttle can be billed as an extra.'
      : answers.shuttleMentioned === 'yes'
      ? 'Shuttle is mentioned.'
      : 'Shuttle is not mentioned.';
  const storage =
    answers.storageMentioned === 'yes'
      ? 'Storage is mentioned.'
      : 'Storage is not mentioned.';
  const extra =
    answers.extraFeesNoted === 'yes'
      ? 'The estimate names extra fees such as stairs, long carry, shuttle, or packing materials.'
      : 'No separate extra-fee sentence was read.';
  return `${packing} ${shuttle} ${storage} ${extra} This list is what the estimate states. It is not a price score.`;
}

function legitimateLead(
  _answers: QuoteCheckAnswers,
  role: QuoteCheckDirectoryRole | null,
  record: QuoteCheckDirectoryRecord
): string {
  const parts = [
    'Legitimacy is not decided in this report. These lines are the public FMCSA facts on file.',
  ];
  if (!record.matched) {
    parts.push('No verified FMCSA match on file.');
    parts.push(
      'Identity, active or inactive authority, carrier or broker role, and complaint history are not available from a directory record.'
    );
    return parts.join(' ');
  }
  if (record.name) parts.push(`Matched record: ${record.name}.`);
  if (role === 'broker') parts.push('FMCSA lists this company as a broker.');
  else if (role === 'carrier') parts.push('FMCSA lists this company as a carrier.');
  else if (role === 'both') parts.push('FMCSA lists this company as both a carrier and a broker.');
  else parts.push('The matched record does not state a carrier or broker role.');
  if (record.authorityStatus) parts.push(`Authority: ${record.authorityStatus}.`);
  else parts.push('Authority status was not on the matched record.');
  if (typeof record.complaintsLast12m === 'number') {
    parts.push(`Public complaint count, last 12 months: ${record.complaintsLast12m}.`);
  } else {
    parts.push('FMCSA complaints: Not available.');
  }
  if (typeof record.complaintsLast36m === 'number') {
    parts.push(`Public complaint count, last 36 months: ${record.complaintsLast36m}.`);
  } else {
    parts.push('FMCSA complaints, last 36 months: Not available.');
  }
  return parts.join(' ');
}

function buildSections(
  answers: AnswersWithClauses,
  findings: QuoteCheckFinding[],
  questions: string[],
  exposureNote: QuoteCheckReport['exposureNote'],
  role: QuoteCheckDirectoryRole | null,
  record: QuoteCheckDirectoryRecord | null
): QuoteCheckSection[] {
  const total = parseMoney(answers.estimatedTotal);
  const cubicFeet = parseMoney(answers.estimateCubicFeet);
  const deposit = parseMoney(answers.depositAmount);
  const byId = new Map(CONSUMER_QUESTIONS.map((item) => [item.id, item.question]));

  const priceBits: string[] = [];
  if (total != null && total > 0 && cubicFeet != null && cubicFeet > 0) {
    priceBits.push(
      `Price per cubic foot is ${formatUsd(total / cubicFeet)} (${formatUsd(total)} ÷ ${Math.round(cubicFeet).toLocaleString('en-US')} cu ft).`
    );
  } else {
    priceBits.push('Price per cubic foot needs both a written total and a cubic-foot figure. Neither number is guessed.');
  }
  priceBits.push(scopeExplanation(answers));
  if (exposureNote) {
    priceBits.push(
      `Most due at delivery under the federal interstate rule is ${formatUsd(exposureNote.educationalMaxAtDelivery)}.`
    );
  } else if (answers.moveScope === 'intrastate' && answers.estimateType === 'non_binding') {
    priceBits.push(
      'This is a same-state move. The federal 110% rule does not apply. State tariff or rules apply instead.'
    );
  } else if (answers.estimateType === 'non_binding') {
    priceBits.push(
      'A federal 110% delivery figure is shown only for an interstate non-binding estimate. This move was not identified as interstate.'
    );
  } else if (total != null && total > 0) {
    priceBits.push(`The written total is ${formatUsd(total)}.`);
  }
  priceBits.push('This is estimate math only.');

  const depositPct =
    deposit != null && total != null && total > 0 ? Math.round((deposit / total) * 100) : null;
  const agreeingBits = [
    deposit != null
      ? `Deposit: ${formatUsd(deposit)}${depositPct != null ? ` (${depositPct}% of the written total)` : ''}.`
      : 'A deposit amount was not read from the estimate.',
  ];
  if (answers.depositNonRefundableWithinDays.trim()) {
    agreeingBits.push(
      `The deposit is non-refundable within ${answers.depositNonRefundableWithinDays} days of the move date.`
    );
  } else if (answers.depositNonRefundable === 'yes') {
    agreeingBits.push(
      'The deposit is non-refundable. The estimate does not state how many days before the move that starts.'
    );
  } else {
    agreeingBits.push('A cancellation or refund window was not read from the estimate.');
  }
  agreeingBits.push(
    answers.valuation === 'released'
      ? 'Valuation on the estimate is released value.'
      : answers.valuation === 'full_value'
        ? 'Valuation on the estimate is full value protection.'
        : 'Valuation is not stated.'
  );
  agreeingBits.push(
    answers.serviceWindowPhrase.trim()
      ? `Delivery window: ${answers.serviceWindowPhrase.trim()}.`
      : 'A delivery window was not read from the estimate.'
  );
  if (answers.extraFeesNoted === 'yes') {
    agreeingBits.push('Extra fees are named on the estimate.');
  }

  const increaseBits: string[] = [];
  if (answers.estimateType === 'non_binding') {
    increaseBits.push('The estimate is non-binding, so the final charges can differ from the written total.');
  } else if (answers.estimateType === 'binding' || answers.estimateType === 'binding_nte') {
    increaseBits.push('Read the written exceptions. A binding or not-to-exceed price can still change when services outside the agreement are added.');
  } else {
    increaseBits.push('The estimate type is not stated, so it is unclear what can change the price.');
  }
  if (answers.surveyWaived === 'yes') {
    increaseBits.push('The physical in-home survey was waived.');
  }
  if (answers.itemizedInventoryMissing === 'yes' || answers.inventoryDetail === 'little_or_none') {
    increaseBits.push('An itemized inventory is missing, so weight or volume can change on load day.');
  } else if (answers.partialInventory === 'yes') {
    increaseBits.push('The inventory covers only some rooms, so items from the others can be added on load day.');
  }
  if (answers.extraFeesNoted === 'yes' || answers.shuttleMentioned === 'yes' || answers.packingIncluded === 'no') {
    increaseBits.push('Excluded services can be billed in addition to the total.');
  }
  if (increaseBits.length === 1) {
    increaseBits.push('A change in weight or volume, or a service that is not in the total, can raise what you pay.');
  }

  const leads: Record<QuoteCheckSection['id'], string> = {
    legitimate: record
      ? legitimateLead(answers, role, record)
      : 'Legitimacy is not decided in this report. Identity, active or inactive authority, carrier or broker role, and complaint history come from a public FMCSA record after an exact USDOT or MC match.',
    price: priceBits.join(' '),
    agreeing: agreeingBits.join(' '),
    increase: increaseBits.join(' '),
    next:
      questions.length > 0
        ? `Before you book, ask these questions and finish these steps. ${questions.length} item${questions.length === 1 ? '' : 's'} are on the checklist.`
        : 'Before you book, confirm the USDOT, the refund window, and the inventory the price is based on.',
  };

  return CONSUMER_QUESTIONS.map((item) => ({
    id: item.id,
    question: byId.get(item.id) ?? item.question,
    lead: leads[item.id],
  }));
}
