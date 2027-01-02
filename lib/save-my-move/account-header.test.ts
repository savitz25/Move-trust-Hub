import assert from "node:assert/strict";
import test from "node:test";

import {
  ASK_ACCOUNT_HOME,
  ASK_SIGN_IN,
  accountHeaderModel,
  accountInitials,
} from "./account-header.ts";

test("signed-out header is Sign in with no initials", () => {
  const model = accountHeaderModel({ loading: false, name: null, email: null });
  assert.equal(model.state, "signed-out");
  assert.equal(model.label, "Sign in");
  assert.equal(model.initials, null);
  assert.equal(model.href, ASK_SIGN_IN);
});

test("signed-in header shows initials and My Hub on desktop and mobile", () => {
  const model = accountHeaderModel({ loading: false, name: "Morgan Lee", email: "morgan@example.com" });
  assert.equal(model.state, "signed-in");
  assert.equal(model.label, "My Hub");
  assert.equal(model.initials, "ML");
  assert.equal(model.href, ASK_ACCOUNT_HOME);
  assert.equal(model.ariaLabel, "My Hub, Morgan Lee");
  assert.notEqual(model.label, "Sign in");
});

test("email-only sessions still get initials", () => {
  assert.equal(accountInitials(null, "ada.lovelace@example.com"), "AL");
  const model = accountHeaderModel({ loading: false, name: null, email: "ada.lovelace@example.com" });
  assert.equal(model.state, "signed-in");
  assert.equal(model.initials, "AL");
  assert.equal(model.ariaLabel, "My Hub");
});

test("pending does not look signed in", () => {
  const model = accountHeaderModel({ loading: true, name: "Morgan Lee", email: "morgan@example.com" });
  assert.equal(model.state, "pending");
  assert.equal(model.initials, null);
  assert.equal(model.href, ASK_SIGN_IN);
});
