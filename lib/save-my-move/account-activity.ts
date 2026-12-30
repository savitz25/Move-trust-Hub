export type ActivityMetric =
  | { id: string; label: string; status: "counted"; value: number }
  | { id: string; label: string; status: "unavailable"; reason: string };

export type MoveAccountCounts = {
  movers: number | null;
  notes: number | null;
  inventories: number | null;
  comparisons: number | null;
  plans: number | null;
  reports: number | null;
};

const UNAVAILABLE = "This count is hidden because the account read did not succeed. It is not zero.";

/**
 * Counts are separate labels. A plan at the report step is included in both
 * Plans and Reports. Note text is never copied into a metric.
 */
export function presentMoveAccountActivity(counts: MoveAccountCounts | null): ActivityMetric[] {
  const source = counts ?? {
    movers: null,
    notes: null,
    inventories: null,
    comparisons: null,
    plans: null,
    reports: null,
  };
  return [
    metric("movers", "Saved movers in this Move account", source.movers),
    metric("notes", "Private notes on account movers", source.notes),
    metric("inventories", "Saved inventories and calculations in this Move account", source.inventories),
    metric("comparisons", "Saved comparisons in this Move account", source.comparisons),
    metric("plans", "Move plans in this Move account", source.plans),
    metric("reports", "Plans at the report step", source.reports),
    {
      id: "readiness",
      label: "Readiness",
      status: "unavailable",
      reason: "Readiness stays on each plan in My Move. This summary does not average it.",
    },
    {
      id: "journey",
      label: "Journey progress on this device",
      status: "unavailable",
      reason: "Journey progress stays in this browser. It is not an account count.",
    },
    {
      id: "device",
      label: "Research stored on this device",
      status: "unavailable",
      reason: "Device shortlists, calculators, and guest plans stay on this device. They are not added to the account numbers.",
    },
  ];
}

function metric(id: string, label: string, value: number | null): ActivityMetric {
  if (value == null || !Number.isInteger(value) || value < 0) {
    return { id, label, status: "unavailable", reason: UNAVAILABLE };
  }
  return { id, label, status: "counted", value };
}
