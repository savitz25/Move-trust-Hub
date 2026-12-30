import React from "react";
import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { MoveEvidenceShowcase } from "../components/intelligence/MoveEvidenceShowcase";
import m from "../data/home/move-network-metrics-v1.json";
Object.assign(globalThis, { React });
test("Rendered homepage preserves generated values and search-only unknowns", () => {
  const html = renderToStaticMarkup(<MoveEvidenceShowcase />);
  for (const row of m.metrics)
    if (row.value !== null)
      assert.ok(html.includes(row.value.toLocaleString("en-US")), row.key);
  assert.ok(html.includes("UNKNOWN"));
  const illinois = m.metrics.find((row) => row.key === "il_current_hhg_roster");
  assert.equal(illinois?.value, null);
  assert.match(String(illinois?.label), /closure pending/);
  assert.equal(html.includes(String(illinois?.label)), false, "unacquired null roster stays off the homepage");
  assert.ok(html.includes("Current roster OPEN_SEARCH_ONLY"));
  assert.ok(html.includes(`${m.homepageStateCards.length} states with published moving intelligence`));
  assert.ok(html.includes("Directory profiles with an MC number"));
});
