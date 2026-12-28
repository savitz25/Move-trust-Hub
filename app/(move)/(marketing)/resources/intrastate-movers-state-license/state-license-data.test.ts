import assert from "node:assert/strict";
import test from "node:test";
import {
  STATE_LICENSE_ROWS,
  UNCONFIRMED_AGENCY_LABEL,
} from "./state-license-data";

test("state license guide has one row per jurisdiction", () => {
  assert.equal(STATE_LICENSE_ROWS.length, 51);
  assert.equal(new Set(STATE_LICENSE_ROWS.map((row) => row.code)).size, 51);
});

test("recorded dates come from the checked-in source, not a single December date", () => {
  assert.equal(
    STATE_LICENSE_ROWS.some((row) => /December 27, 2026/.test(row.recordedDate)),
    false,
  );
  assert.equal(
    STATE_LICENSE_ROWS.filter((row) => row.recordedDate === "Matrix August 21, 2026").length > 0,
    true,
  );
  const georgia = STATE_LICENSE_ROWS.find((row) => row.code === "GA");
  assert.equal(georgia?.recordedDate, "Retrieved September 24, 2026");
  assert.match(georgia?.agency ?? "", /Georgia Department of Public Safety/);
  assert.doesNotMatch(georgia?.agency ?? "", /confirm/i);
});

test("unconfirmed matrix agencies are not named", () => {
  for (const row of STATE_LICENSE_ROWS) {
    assert.equal(/\(confirm/i.test(row.agency ?? ""), false);
    assert.equal(/Varies or is conditional/i.test(row.requirement), false);
    if (!row.agency && row.code !== "DE") {
      assert.match(row.requirement, /Not yet confirmed by MoveTrustHub/);
    }
  }
  const delaware = STATE_LICENSE_ROWS.find((row) => row.code === "DE");
  assert.equal(delaware?.agency, null);
  assert.equal(
    delaware?.requirement,
    "No statewide household-goods mover license is commonly cited. Municipal or consumer-protection rules may still apply.",
  );
  assert.equal(UNCONFIRMED_AGENCY_LABEL.includes("Not yet confirmed by MoveTrustHub"), true);
});

test("existing state research and lookup pages are linked", () => {
  const href = (code: string) => STATE_LICENSE_ROWS.find((row) => row.code === code)?.siteLookup?.href;
  assert.equal(href("CA"), "/california/citations");
  assert.equal(href("NJ"), "/new-jersey/notices");
  assert.equal(href("KY"), "/kentucky");
  assert.equal(href("CT"), "/connecticut");
  assert.equal(href("SC"), "/south-carolina");
  assert.equal(href("NE"), "/nebraska");
  assert.equal(href("OK"), "/oklahoma");
  assert.equal(STATE_LICENSE_ROWS.filter((row) => row.siteLookup).length, 38);
  assert.equal(STATE_LICENSE_ROWS.filter((row) => row.agency).length > 5, true);
  assert.equal(STATE_LICENSE_ROWS.filter((row) => row.officialLookup).length > 5, true);
});
