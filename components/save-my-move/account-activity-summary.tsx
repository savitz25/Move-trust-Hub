import type { ActivityMetric } from "@/lib/save-my-move/account-activity";

export function AccountActivitySummary({ metrics }: { metrics: ActivityMetric[] }) {
  return (
    <section aria-label="Move account activity" className="mb-8 rounded-2xl border p-4 md:p-5">
      <h2 className="text-lg font-semibold">Move account activity</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        Counts from this signed-in Move account. Saved calculations are the inventory records, not a second count. A plan at the report step is listed under both plans and reports. Private note text is not shown.
      </p>
      <dl className="mt-4 space-y-3 text-sm">
        {metrics.map((metric) => (
          <div key={metric.id} className="flex flex-col gap-1 border-t pt-3 first:border-t-0 first:pt-0 sm:flex-row sm:items-baseline sm:justify-between">
            <dt>{metric.label}</dt>
            <dd className="font-semibold sm:text-right">
              {metric.status === "counted" ? metric.value : "Not counted"}
              {metric.status === "unavailable" ? (
                <span className="mt-1 block text-xs font-normal text-muted-foreground sm:max-w-sm">{metric.reason}</span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
