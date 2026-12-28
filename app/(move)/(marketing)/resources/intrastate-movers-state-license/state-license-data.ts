import regulatoryMatrix from "@/docs/task-011a-50-state-mover-regulatory-matrix.json";
import coloradoSnapshot from "@/lib/colorado-intelligence/accepted-snapshot.json";

type MatrixState = (typeof regulatoryMatrix.states)[number];

type SiteLookup = {
  href: string;
  label: string;
};

const SITE_LOOKUPS: Readonly<Record<string, SiteLookup>> = {
  CO: { href: "/colorado/permits", label: "Colorado permit lookup" },
  FL: { href: "/florida/registrations", label: "Florida registration lookup" },
  NY: { href: "/new-york/bulletin", label: "New York bulletin observations" },
  PA: {
    href: "/pennsylvania/operators",
    label: "Pennsylvania operator lookup",
  },
  VA: {
    href: "/virginia/household-goods",
    label: "Virginia household-goods lookup",
  },
};

const REQUIREMENT_LABELS: Readonly<
  Record<MatrixState["intrastateHhgAuthorityRequired"], string>
> = {
  YES: "Yes",
  NO: "No statewide household-goods mover license identified in site data",
  CONDITIONAL: "Varies or is conditional; check agency requirements",
  UNKNOWN: "Not established in site data",
};

function displayAgency(state: MatrixState): string {
  if (state.stateCode === "CO") return coloradoSnapshot.regulator.agency;

  return state.primaryRegulator
    .replace(/\s*\(research continuity\)/gi, "")
    .replace(/\s*\(confirm[^)]*\)/gi, "");
}

function officialLookup(state: MatrixState): string | null {
  if (state.stateCode === "CO") return coloradoSnapshot.regulator.permit_search;
  return state.publicLookupUrl;
}

export const STATE_LICENSE_DATA_AS_OF = "December 27, 2026";

export const STATE_LICENSE_ROWS = regulatoryMatrix.states.map((state) => ({
  code: state.stateCode,
  name: state.stateName,
  requirement: REQUIREMENT_LABELS[state.intrastateHhgAuthorityRequired],
  agency: displayAgency(state),
  officialLookup: officialLookup(state),
  siteLookup: SITE_LOOKUPS[state.stateCode] ?? null,
}));
