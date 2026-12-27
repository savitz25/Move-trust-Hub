/**
 * Read-only FMCSA SAFER observations for high-visibility profiles.
 * Display may cite these. They are not a database write and they are not a rank.
 * Each sentence is the operating-authority line from that snapshot, not an inference.
 */
export type ReviewedSaferSnapshot = {
  usdot: string;
  legalName: string;
  dbaName: string | null;
  asOf: string;
  retrievedAt: string;
  url: string;
  /** Classifier-friendly entity label. Freight-forwarder authority stays in authorityText. */
  entityType: 'Carrier' | 'Broker' | 'Carrier/Broker';
  householdGoodsMotorCarrier: boolean;
  householdGoodsBroker: boolean;
  mcNumbers: string[];
  /** FF or other dockets that must not be labeled as the MC number. */
  otherDockets: string[];
  operation: 'interstate';
  authorityText: string;
  registrationNote: string | null;
};

function usdotKey(value: string | null | undefined): string {
  return String(value ?? '').replace(/\D/g, '').replace(/^0+/, '');
}

export function findReviewedSaferSnapshot(
  usdot: string | null | undefined,
): ReviewedSaferSnapshot | null {
  const key = usdotKey(usdot);
  if (!key || key === '0') return null;
  return reviewedSaferSnapshots.find((row) => usdotKey(row.usdot) === key) ?? null;
}

export const reviewedSaferSnapshots: readonly ReviewedSaferSnapshot[] = [
  {
    usdot: '614506',
    legalName: 'AMERICAN VAN LINES INC',
    dbaName: null,
    asOf: '2026-12-20',
    retrievedAt: '2026-12-23',
    url: 'https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=614506',
    entityType: 'Carrier',
    householdGoodsMotorCarrier: true,
    householdGoodsBroker: false,
    mcNumbers: ['294798'],
    otherDockets: [],
    operation: 'interstate',
    authorityText:
      'Authorized for motor carrier of household goods and motor carrier of property (except household goods). USDOT status: active.',
    registrationNote: null,
  },
  {
    usdot: '373544',
    legalName: 'GENTLE GIANT INTERSTATE COMPANY LLC',
    dbaName: 'GENTLE GIANT MOVING COMPANY',
    asOf: '2026-12-21',
    retrievedAt: '2026-12-23',
    url: 'https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=373544',
    entityType: 'Carrier',
    householdGoodsMotorCarrier: true,
    householdGoodsBroker: false,
    mcNumbers: ['218762'],
    otherDockets: [],
    operation: 'interstate',
    authorityText:
      'Authorized for motor carrier of household goods and motor carrier of property (except household goods). USDOT status: active.',
    registrationNote: null,
  },
  {
    usdot: '76235',
    legalName: 'ALLIED VAN LINES INC',
    dbaName: null,
    asOf: '2026-12-21',
    retrievedAt: '2026-12-23',
    url: 'https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=76235',
    entityType: 'Carrier/Broker',
    householdGoodsMotorCarrier: true,
    householdGoodsBroker: true,
    mcNumbers: ['15735'],
    otherDockets: ['FF-9490'],
    operation: 'interstate',
    authorityText:
      'Authorized for motor carrier of household goods, broker of household goods, motor carrier of property (except household goods), broker of property (except household goods), and freight forwarder of property (except household goods). USDOT status: active.',
    registrationNote: null,
  },
  {
    usdot: '77949',
    legalName: 'UNITED VAN LINES LLC',
    dbaName: 'UNITED VAN LINES',
    asOf: '2026-12-21',
    retrievedAt: '2026-12-23',
    url: 'https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=77949',
    entityType: 'Carrier/Broker',
    householdGoodsMotorCarrier: true,
    householdGoodsBroker: true,
    mcNumbers: ['67234'],
    otherDockets: ['FF-9300'],
    operation: 'interstate',
    authorityText:
      'Authorized for motor carrier of household goods, freight forwarder of household goods, broker of household goods, motor carrier of property (except household goods), broker of property (except household goods), and freight forwarder of property (except household goods). USDOT status: active.',
    registrationNote: 'SAFER marked carrier registration information as outdated on this snapshot.',
  },
  {
    usdot: '125550',
    legalName: 'ATLAS VAN LINES INC',
    dbaName: null,
    asOf: '2026-12-21',
    retrievedAt: '2026-12-23',
    url: 'https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=125550',
    entityType: 'Carrier/Broker',
    householdGoodsMotorCarrier: true,
    householdGoodsBroker: true,
    mcNumbers: ['130921', '79658'],
    otherDockets: [],
    operation: 'interstate',
    authorityText:
      'Authorized for motor carrier of household goods, broker of household goods, motor carrier of property (except household goods), and broker of property (except household goods). USDOT status: active.',
    registrationNote: null,
  },
  {
    usdot: '125563',
    legalName: 'MAYFLOWER TRANSIT LLC',
    dbaName: 'AERO MAYFLOWER TRANSIT COMPANY',
    asOf: '2026-12-26',
    retrievedAt: '2026-12-26',
    url: 'https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=125563',
    entityType: 'Carrier/Broker',
    householdGoodsMotorCarrier: true,
    householdGoodsBroker: true,
    mcNumbers: ['2934'],
    otherDockets: ['FF-7137'],
    operation: 'interstate',
    authorityText:
      'Authorized for motor carrier of household goods, freight forwarder of household goods, broker of household goods, motor carrier of property (except household goods), freight forwarder of property (except household goods), and broker of property (except household goods). USDOT status: active.',
    registrationNote: null,
  },
  {
    usdot: '70851',
    legalName: 'NORTH AMERICAN VAN LINES INC',
    dbaName: null,
    asOf: '2026-12-26',
    retrievedAt: '2026-12-26',
    url: 'https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=70851',
    entityType: 'Carrier/Broker',
    householdGoodsMotorCarrier: true,
    householdGoodsBroker: true,
    mcNumbers: ['107012'],
    otherDockets: ['FF-54052'],
    operation: 'interstate',
    authorityText:
      'Authorized for motor carrier of household goods, broker of household goods, motor carrier of property (except household goods), freight forwarder of property (except household goods), and broker of property (except household goods). USDOT status: active.',
    registrationNote: null,
  },
];
