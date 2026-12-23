/**
 * Read-only FMCSA SAFER observations for high-visibility profiles.
 * Display may cite these. They are not a database write and they are not a rank.
 * Each sentence is the operating-authority line from that snapshot, not an inference.
 * Interstate shortlist eligibility reads this same list through the USDOT lookup
 * in lib/fmcsa/safer-hhg-evidence.ts. Do not add rows that have not been reviewed.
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
  /**
   * Out-of-service result from the same SAFER lookup.
   * Omit this field when the lookup did not capture it. Do not assume no order.
   */
  outOfServiceOrder?: 'no-order' | 'order';
  /** Date of the out-of-service result. Null when the lookup recorded no order and no date. */
  outOfServiceDate?: string | null;
};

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
];
