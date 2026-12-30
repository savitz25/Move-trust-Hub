/**
 * Move Quote Check Phase 1–3 — questionnaire + report contracts.
 * Research only; no PII storage by default.
 */

export type EstimateType =
  | 'binding'
  | 'non_binding'
  | 'binding_nte'
  | 'not_sure';

export type CompanyRole = 'carrier' | 'broker' | 'unclear';

export type SurveyBasis =
  | 'in_home'
  | 'virtual'
  | 'phone_only'
  | 'not_sure';

export type InventoryDetail =
  | 'itemized'
  | 'room_or_volume'
  | 'little_or_none'
  | 'not_sure';

export type DepositTiming =
  | 'before_load'
  | 'at_booking'
  | 'at_delivery'
  | 'not_sure'
  | 'none';

export type PaymentMethod =
  | 'card'
  | 'check'
  | 'cash'
  | 'wire'
  | 'zelle'
  | 'other'
  | 'not_sure';

export type ValuationType =
  | 'released'
  | 'full_value'
  | 'unclear';

export type YesNoUnsure = 'yes' | 'no' | 'not_sure';

export type MoveScope = 'interstate' | 'intrastate' | 'unknown';

export type QuoteCheckAnswers = {
  estimateType: EstimateType;
  companyName: string;
  usdot: string;
  mcNumber: string;
  companyRole: CompanyRole;
  /** Phrase from the estimate that suggests a broker arranges the move. Empty if none. */
  brokerWordingPhrase: string;
  surveyBasis: SurveyBasis;
  inventoryDetail: InventoryDetail;
  estimatedTotal: string;
  depositAmount: string;
  depositTiming: DepositTiming;
  paymentMethod: PaymentMethod;
  valuation: ValuationType;
  /** Optional mover estimate cubic feet (from paper / paste) */
  estimateCubicFeet: string;
  /** Optional mover estimate weight in pounds */
  estimateWeightLbs: string;
  /** Phase 4 — services clarity */
  packingIncluded: YesNoUnsure;
  shuttleMentioned: YesNoUnsure;
  storageMentioned: YesNoUnsure;
  signedCustomer: YesNoUnsure;
  signedCompany: YesNoUnsure;
  datesPresent: YesNoUnsure;
  originDestinationPresent: YesNoUnsure;
  rightsBookletReferenced: YesNoUnsure;
  blankOrSubjectToChange: YesNoUnsure;
  /** Interstate when origin and destination states differ. Unknown until the estimate says. */
  moveScope: MoveScope;
  /** Explicit waiver of a physical in-home survey. */
  surveyWaived: YesNoUnsure;
  /** Estimate says an itemized inventory is not attached. */
  itemizedInventoryMissing: YesNoUnsure;
  /** Days before the move when the deposit becomes non-refundable. Empty if unstated. */
  depositNonRefundableWithinDays: string;
  /** Deposit is non-refundable even when the estimate states no day count. */
  depositNonRefundable: YesNoUnsure;
  /** Pickup or delivery window copied from the estimate. */
  serviceWindowPhrase: string;
  /** Stairs, shuttle, long carry, or packing called out as extra. */
  extraFeesNoted: YesNoUnsure;
};

export type FindingSeverity = 'info' | 'review' | 'high';

export type FindingStatus = 'present' | 'needs_review' | 'missing_unclear';

export type QuoteCheckFinding = {
  id: string;
  severity: FindingSeverity;
  status: FindingStatus;
  title: string;
  explanation: string;
  action: string;
  citation: string;
  family:
    | 'estimate_type'
    | 'identity'
    | 'survey'
    | 'inventory'
    | 'inventory_compare'
    | 'deposit'
    | 'valuation'
    | 'completeness';
};

export type QuoteCheckReport = {
  summaryHeadline: string;
  summaryBody: string;
  estimateTypeLabel: string;
  reviewCount: number;
  highCount: number;
  infoCount: number;
  findings: QuoteCheckFinding[];
  /** Educational delivery cap when non-binding + total provided (110% of the estimate) */
  exposureNote: {
    estimatedTotal: number;
    educationalMaxAtDelivery: number;
    explanation: string;
  } | null;
  /** Phase 3 — inventory vs estimate volume/weight */
  inventoryComparison: InventoryComparisonResult | null;
  questions: string[];
  verifyDotHref: string | null;
  /** Five consumer questions. Leads are template text, not a verdict. */
  sections: QuoteCheckSection[];
};

export type QuoteCheckSectionId = 'legitimate' | 'price' | 'agreeing' | 'increase' | 'next';

export type QuoteCheckSection = {
  id: QuoteCheckSectionId;
  question: string;
  lead: string;
};

/** Phase 3 comparison payload (also defined behaviorally in inventory-compare.ts) */
export type InventoryComparisonStatus =
  | 'aligned'
  | 'below'
  | 'above'
  | 'moderate_mismatch'
  | 'material_mismatch'
  | 'awaiting_confirmation'
  | 'declined'
  | 'unavailable';

export type InventoryComparisonResult = {
  status: InventoryComparisonStatus;
  basis: 'volume' | 'weight' | 'none';
  moverCuFt: number | null;
  moverWeightLbs: number | null;
  userCuFt: number | null;
  userWeightLbs: number | null;
  userItemCount: number | null;
  absDiffCuFt: number | null;
  pctDiffCuFt: number | null;
  absDiffLbs: number | null;
  pctDiffLbs: number | null;
  headline: string;
  body: string;
  prompt?: string;
  /** True when the saved list is short, small, or older than 60 days. */
  looksIncompleteOrOld?: boolean;
};

export const DEFAULT_ANSWERS: QuoteCheckAnswers = {
  estimateType: 'not_sure',
  companyName: '',
  usdot: '',
  mcNumber: '',
  companyRole: 'unclear',
  brokerWordingPhrase: '',
  surveyBasis: 'not_sure',
  inventoryDetail: 'not_sure',
  estimatedTotal: '',
  depositAmount: '',
  depositTiming: 'not_sure',
  paymentMethod: 'not_sure',
  valuation: 'unclear',
  estimateCubicFeet: '',
  estimateWeightLbs: '',
  packingIncluded: 'not_sure',
  shuttleMentioned: 'not_sure',
  storageMentioned: 'not_sure',
  signedCustomer: 'not_sure',
  signedCompany: 'not_sure',
  datesPresent: 'not_sure',
  originDestinationPresent: 'not_sure',
  rightsBookletReferenced: 'not_sure',
  blankOrSubjectToChange: 'not_sure',
  moveScope: 'unknown',
  surveyWaived: 'not_sure',
  itemizedInventoryMissing: 'not_sure',
  depositNonRefundableWithinDays: '',
  depositNonRefundable: 'not_sure',
  serviceWindowPhrase: '',
  extraFeesNoted: 'not_sure',
};
