import regulatoryMatrix from "@/docs/task-011a-50-state-mover-regulatory-matrix.json";

type MatrixState = (typeof regulatoryMatrix.states)[number];

export type SiteLookup = {
  href: string;
  label: string;
};

export type StateLicenseRow = {
  code: string;
  name: string;
  requirement: string;
  /** Null when the checked-in source does not confirm an agency name. */
  agency: string | null;
  officialLookup: string | null;
  siteLookup: SiteLookup | null;
  /** The date actually recorded on the source this row uses. */
  recordedDate: string;
};

const MATRIX_RECORDED_DATE = "Matrix August 21, 2026";
const NOT_CONFIRMED = "Not yet confirmed by MoveTrustHub.";

/**
 * Newer than the August 21, 2026 matrix. Agency, official lookup, requirement,
 * and date come from the checked-in module or state page, not from a guessed
 * matrix name.
 */
const NEWER_SOURCES: Readonly<Record<string, Omit<StateLicenseRow, "code" | "name" | "siteLookup">>> = {
  AL: {
    requirement: "Yes",
    agency: "Alabama Public Service Commission, Motor Carrier Services",
    officialLookup: "https://psc.alabama.gov/motor-carrier-section/",
    recordedDate: "Retrieved October 5, 2026",
  },
  AR: {
    requirement: "Yes",
    agency: "Arkansas Department of Transportation, Legal Division",
    officialLookup: "https://ardot.gov/divisions/legal/arkansas-intrastate-authority/",
    recordedDate: "Retrieved October 6, 2026",
  },
  CA: {
    requirement: "Yes",
    agency: "Bureau of Household Goods and Services",
    officialLookup: "https://bhgs.dca.ca.gov/licensee/index.shtml",
    recordedDate: "Snapshot September 3, 2026",
  },
  CO: {
    requirement: "Yes. A person needs a Colorado PUC permit to operate as an intrastate mover.",
    agency: "Colorado Public Utilities Commission",
    officialLookup: "https://www.dora.state.co.us/pls/real/PUC_Permit.Search_Form",
    recordedDate: "Snapshot September 9, 2026",
  },
  CT: {
    requirement: "Yes",
    agency: "Connecticut Department of Transportation, Bureau of Public Transportation, Regulatory & Compliance Unit",
    officialLookup:
      "https://portal.ct.gov/dot/publictrans/bureau-of-public-transportation/household-goods-movers-with-ctdot-cert",
    recordedDate: "Retrieved September 28, 2026",
  },
  GA: {
    requirement: "Yes",
    agency: "Georgia Department of Public Safety, Commercial Vehicle Enforcement / Regulatory Compliance",
    officialLookup: "https://regulatorycompliance.gamccd.net/public/",
    recordedDate: "Retrieved September 24, 2026",
  },
  ID: {
    requirement: NOT_CONFIRMED,
    agency:
      "Idaho State Police Commercial Vehicle Services, Idaho Legislature, and Idaho Public Utilities Commission",
    officialLookup: "https://isp.idaho.gov/cvs/commodities/",
    recordedDate: "Retrieved October 6, 2026",
  },
  IL: {
    requirement: "Yes",
    agency: "Illinois Commerce Commission — Transportation Division",
    officialLookup: "https://www.icc.illinois.gov/authority/household-goods-movers",
    recordedDate: "Retrieved September 12, 2026",
  },
  IN: {
    requirement: "Yes",
    agency: "Indiana Department of Revenue, Motor Carrier Services",
    officialLookup:
      "https://www.in.gov/dor/motor-carrier-services/usdot-and-ucr/indiana-intrastate-passenger-and-household-good-authority/",
    recordedDate: "Retrieved September 29, 2026",
  },
  IA: {
    requirement: "Yes. An intrastate household-goods carrier needs an Iowa motor-carrier permit.",
    agency: "Iowa DOT Motor Carrier Services",
    officialLookup: "https://iowadot.gov/motor-carriers",
    recordedDate: "Reviewed October 6, 2026",
  },
  KS: {
    requirement: NOT_CONFIRMED,
    agency: "Kansas Corporation Commission",
    officialLookup: "https://www.kcc.ks.gov/motor-carrier-search",
    recordedDate: "Retrieved October 6, 2026",
  },
  KY: {
    requirement: "Yes",
    agency: "Kentucky Transportation Cabinet, Department of Vehicle Regulation, Division of Motor Carriers",
    officialLookup: "https://drive.ky.gov/Motor-Carriers/Pages/Household-Goods.aspx",
    recordedDate: "List dated September 1, 2026",
  },
  LA: {
    requirement: "Yes",
    agency: "Louisiana Public Service Commission, Transportation Division",
    officialLookup: "https://www.lpsc.louisiana.gov/Carrier_HGM",
    recordedDate: "Retrieved October 5, 2026",
  },
  MD: {
    requirement: "Yes",
    agency: "Maryland Department of Labor, Division of Occupational and Professional Licensing",
    officialLookup: "https://www.labor.maryland.gov/license/hgm/",
    recordedDate: "Retrieved September 29, 2026",
  },
  MA: {
    requirement: "Yes",
    agency: "Massachusetts Department of Public Utilities",
    officialLookup: "https://www.mass.gov/guides/moving-within-massachusetts",
    recordedDate: "Source June 16, 2026",
  },
  MI: {
    requirement: "Yes",
    agency: "Michigan State Police Commercial Vehicle Enforcement Division",
    officialLookup: "https://www.michigan.gov/msp/divisions/cved/regulatory",
    recordedDate: "Retrieved September 28, 2026",
  },
  MN: {
    requirement: "Yes",
    agency: "Minnesota Department of Transportation",
    officialLookup: "https://www.dot.state.mn.us/cvo/household-goods.html",
    recordedDate: "Retrieved September 26, 2026",
  },
  MS: {
    requirement: "Yes",
    agency: "Mississippi Department of Transportation, Motor Carrier",
    officialLookup:
      "https://mdot.ms.gov/documents/Enforcement/Regulations/Household%20Goods%20and%20Passenger%20Carriers%20Guidelines.pdf",
    recordedDate: "Retrieved October 5, 2026",
  },
  MO: {
    requirement: "Yes",
    agency: "Missouri Department of Transportation",
    officialLookup: "https://www.modot.org/media/53733",
    recordedDate: "Source September 29, 2025",
  },
  NE: {
    requirement: "Yes. The PSC licensee table is the recorded household-goods authority evidence.",
    agency: "Nebraska Public Service Commission",
    officialLookup: "https://psc.nebraska.gov/household-goods-movers-licensees",
    recordedDate: "Page modified October 6, 2026",
  },
  NV: {
    requirement: NOT_CONFIRMED,
    agency: "Nevada Transportation Authority",
    officialLookup: "https://nta.nv.gov/Carriers/Tariffs-Certificates/",
    recordedDate: "Retrieved September 25, 2026",
  },
  NJ: {
    requirement: "Yes. A New Jersey license is required to move household goods within New Jersey.",
    agency: "New Jersey Division of Consumer Affairs — Public Movers and Warehousemen / Regulated Business Section",
    officialLookup: "https://rgbportal.dca.njoag.gov/public-view/",
    recordedDate: "Snapshot September 3, 2026",
  },
  NM: {
    requirement: "Yes",
    agency: "New Mexico Public Regulation Commission",
    officialLookup: "https://www.prc.nm.gov/consumer-relations/company-directory/household-goods-movers/",
    recordedDate: "Retrieved October 6, 2026",
  },
  NY: {
    requirement: "Yes",
    agency: "New York State Department of Transportation — Office of Modal Safety and Security",
    officialLookup: "https://www.dot.ny.gov/divisions/operating/osss/truck/registration-licensing",
    recordedDate: "Source September 9, 2026",
  },
  NC: {
    requirement: NOT_CONFIRMED,
    agency: "North Carolina Utilities Commission",
    officialLookup: "https://www.ncuc.gov/industries/transportation/movingguide.html",
    recordedDate: "Source September 8, 2026",
  },
  OH: {
    requirement: "Yes. A household-goods certificate is the recorded credential. A complete public roster was not acquired.",
    agency: "Public Utilities Commission of Ohio",
    officialLookup: "https://puco.ohio.gov/",
    recordedDate: "Retrieved September 18, 2026",
  },
  OK: {
    requirement: "Yes. The acquired household-goods list is dated November 27, 2023 and is not a current census.",
    agency: "Oklahoma Corporation Commission, Transportation Division",
    officialLookup: "https://oklahoma.gov/occ/divisions/transportation/household-goods-movers.html",
    recordedDate: "List dated November 27, 2023",
  },
  OR: {
    requirement: "Yes",
    agency: "Oregon Department of Transportation — Commerce and Compliance Division",
    officialLookup: "https://www.oregon.gov/odot/mct/pages/household-goods-moving.aspx",
    recordedDate: "Retrieved September 16, 2026",
  },
  PA: {
    requirement: "Yes",
    agency: "Pennsylvania Public Utility Commission",
    officialLookup: "https://www.puc.pa.gov/motor-carrier/limos-taxis-movers/",
    recordedDate: "Retrieved September 17, 2026",
  },
  SC: {
    requirement: "Yes",
    agency: "South Carolina Office of Regulatory Staff and Public Service Commission",
    officialLookup: "https://ors.sc.gov/regulated-utilities/transportation/class-e",
    recordedDate: "Source August 4, 2026",
  },
  TN: {
    requirement: NOT_CONFIRMED,
    agency: "Tennessee Department of Revenue",
    officialLookup: "https://www.tn.gov/revenue/motor-carrier/intrastate-authority.html",
    recordedDate: "Retrieved September 24, 2026",
  },
  TX: {
    requirement: "Yes",
    agency: "Texas Department of Motor Vehicles",
    officialLookup: "https://www.txdmv.gov/motorists/consumer-protection/dont-make-a-move",
    recordedDate: "Snapshot September 3, 2026",
  },
  UT: {
    requirement: NOT_CONFIRMED,
    agency: "Utah Department of Transportation",
    officialLookup: "https://connect.udot.utah.gov/business/motor-carriers/",
    recordedDate: "Retrieved October 6, 2026",
  },
  VA: {
    requirement:
      "Household-goods carrier authority is required when the move goes further than 30 miles from where it started.",
    agency: "Virginia Department of Motor Vehicles — Motor Carrier Services",
    officialLookup: "https://www.dmv.virginia.gov/businesses/motor-carriers/intrastate/house-goods",
    recordedDate: "Retrieved September 10, 2026",
  },
  WA: {
    requirement: "Yes",
    agency: "Washington Utilities and Transportation Commission",
    officialLookup: "https://www.utc.wa.gov/companies?exposed_select_industry=568&regulatory_status=1",
    recordedDate: "Snapshot September 4, 2026",
  },
  WV: {
    requirement: NOT_CONFIRMED,
    agency: "Public Service Commission of West Virginia, Transportation Division / Motor Carrier Section",
    officialLookup: "http://www.psc.state.wv.us/scripts/utilities/tblMCCertificatesSearch.cfm",
    recordedDate: "Retrieved October 6, 2026",
  },
  WI: {
    requirement: "WisDOT publishes LC authority rules. No public household-goods roster was acquired.",
    agency: "Wisconsin Department of Transportation, DMV Motor Carrier Services",
    officialLookup: "https://www.wisconsindot.gov/Pages/dmv/com-drv-vehs/mtr-car-trkr/mc-authority.aspx",
    recordedDate: "Retrieved September 29, 2026",
  },
};

const SITE_LOOKUPS: Readonly<Record<string, SiteLookup>> = {
  AL: { href: "/alabama", label: "Alabama research" },
  AR: { href: "/arkansas", label: "Arkansas research" },
  CA: { href: "/california/citations", label: "California citations" },
  CO: { href: "/colorado/permits", label: "Colorado permit lookup" },
  CT: { href: "/connecticut", label: "Connecticut state roster" },
  FL: { href: "/florida/registrations", label: "Florida registration lookup" },
  GA: { href: "/georgia/mca", label: "Georgia household-goods lookup" },
  ID: { href: "/idaho", label: "Idaho research" },
  IL: { href: "/illinois", label: "Illinois research" },
  IN: { href: "/indiana", label: "Indiana research" },
  IA: { href: "/iowa", label: "Iowa research" },
  KS: { href: "/kansas", label: "Kansas research" },
  KY: { href: "/kentucky", label: "Kentucky state roster" },
  LA: { href: "/louisiana", label: "Louisiana research" },
  MD: { href: "/maryland", label: "Maryland research" },
  MA: { href: "/massachusetts/certificates", label: "Massachusetts certificates" },
  MI: { href: "/michigan", label: "Michigan research" },
  MN: { href: "/minnesota", label: "Minnesota research" },
  MS: { href: "/mississippi", label: "Mississippi research" },
  MO: { href: "/missouri", label: "Missouri research" },
  NE: { href: "/nebraska", label: "Nebraska state roster" },
  NV: { href: "/nevada/cpcn", label: "Nevada CPCN lookup" },
  NJ: { href: "/new-jersey/notices", label: "New Jersey notices" },
  NM: { href: "/new-mexico", label: "New Mexico research" },
  NY: { href: "/new-york/bulletin", label: "New York bulletin observations" },
  NC: { href: "/north-carolina/c-numbers", label: "North Carolina certificate numbers" },
  OH: { href: "/ohio", label: "Ohio research" },
  OK: { href: "/oklahoma", label: "Oklahoma state roster" },
  OR: { href: "/oregon/authorized", label: "Oregon authorized carriers" },
  PA: { href: "/pennsylvania/operators", label: "Pennsylvania operator lookup" },
  SC: { href: "/south-carolina", label: "South Carolina state roster" },
  TN: { href: "/tennessee", label: "Tennessee research" },
  TX: { href: "/texas", label: "Texas research" },
  UT: { href: "/utah", label: "Utah research" },
  VA: { href: "/virginia/household-goods", label: "Virginia household-goods lookup" },
  WA: { href: "/washington/directory", label: "Washington carrier directory" },
  WV: { href: "/west-virginia", label: "West Virginia research" },
  WI: { href: "/wisconsin", label: "Wisconsin research" },
};

const SPECIFIC_MATRIX_NOTES: Readonly<Record<string, string>> = {
  AZ: "Not yet confirmed by MoveTrustHub. The recorded note could not tell a statewide certificate from municipal rules.",
  DE: "No statewide household-goods mover license is commonly cited. Municipal or consumer-protection rules may still apply.",
};

function matrixAgency(state: MatrixState): string | null {
  const name = state.primaryRegulator?.trim() ?? "";
  if (!name) return null;
  if (/confirm|fragmented|lineage|research continuity/i.test(name)) return null;
  if (/^no statewide/i.test(name)) return null;
  return name;
}

function matrixRequirement(state: MatrixState, agency: string | null): string {
  const specific = SPECIFIC_MATRIX_NOTES[state.stateCode];
  if (specific) return specific;
  if (state.intrastateHhgAuthorityRequired === "YES" && agency) return "Yes";
  if (state.intrastateHhgAuthorityRequired === "NO" && state.stateCode === "DE") {
    return SPECIFIC_MATRIX_NOTES.DE;
  }
  return NOT_CONFIRMED;
}

function matrixOfficialLookup(state: MatrixState, agency: string | null): string | null {
  if (!agency) return null;
  const url = state.publicLookupUrl?.trim();
  return url ? url : null;
}

export const STATE_LICENSE_ROWS: StateLicenseRow[] = regulatoryMatrix.states.map((state) => {
  const newer = NEWER_SOURCES[state.stateCode];
  const agency = newer ? newer.agency : matrixAgency(state);
  return {
    code: state.stateCode,
    name: state.stateName,
    requirement: newer ? newer.requirement : matrixRequirement(state, agency),
    agency,
    officialLookup: newer ? newer.officialLookup : matrixOfficialLookup(state, agency),
    siteLookup: SITE_LOOKUPS[state.stateCode] ?? null,
    recordedDate: newer ? newer.recordedDate : MATRIX_RECORDED_DATE,
  };
});

export const UNCONFIRMED_AGENCY_LABEL =
  "Not yet confirmed by MoveTrustHub; check with the state.";
