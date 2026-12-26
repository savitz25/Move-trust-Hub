import assert from "node:assert/strict";
import test from "node:test";
import {
  centralReturnFromNextPath,
  centralReturnRuntime,
  myMovePathWithReturn,
  safeCentralReturn,
} from "./central-return.ts";

test("accepts the My TrustHub home and account paths", () => {
  assert.equal(safeCentralReturn("https://www.asktrusthub.com/my"), "https://www.asktrusthub.com/my");
  assert.equal(
    safeCentralReturn("https://www.asktrusthub.com/my/hubs/move"),
    "https://www.asktrusthub.com/my/hubs/move",
  );
});

test("preserves only a safe return on the My Move path", () => {
  const path = myMovePathWithReturn("https://www.asktrusthub.com/my/hubs/move");
  assert.equal(centralReturnFromNextPath(path), "https://www.asktrusthub.com/my/hubs/move");
  assert.equal(myMovePathWithReturn("https://evil.example/my"), "/my-move");
  assert.equal(centralReturnFromNextPath("/my-move?mth_return=https%3A%2F%2Fevil.example%2Fmy"), null);
  assert.equal(centralReturnFromNextPath("https://evil.example/my-move"), null);
});

test("rejects other sites, public routes, and credentials", () => {
  assert.equal(safeCentralReturn("https://evil.example/my"), null);
  assert.equal(safeCentralReturn("https://www.asktrusthub.com/research-services"), null);
  assert.equal(safeCentralReturn("https://user:secret@www.asktrusthub.com/my"), null);
  assert.equal(safeCentralReturn("javascript:alert(1)"), null);
  assert.equal(safeCentralReturn(undefined), null);
});

test("drops the query and keeps only approved Ask account paths", () => {
  const project = "https://asktrusthub.com/my/sessions/11111111-1111-4111-8111-111111111111";
  assert.equal(
    safeCentralReturn("https://www.asktrusthub.com/my/saved?next=/my/sign-in&notice=1"),
    "https://www.asktrusthub.com/my/saved",
  );
  assert.equal(safeCentralReturn("https://www.asktrusthub.com/my/sign-in?next=/my"), null);
  assert.equal(safeCentralReturn("https://www.asktrusthub.com/my/handoff/finish?x=1"), null);
  assert.equal(safeCentralReturn(`${project}#section`), project);
  assert.equal(safeCentralReturn("https://www.asktrusthub.com/my/projects/11111111-1111-6111-8111-111111111111"), null);
  assert.equal(myMovePathWithReturn("https://www.asktrusthub.com/my/saved?x=1"), "/my-move?mth_return=https%3A%2F%2Fwww.asktrusthub.com%2Fmy%2Fsaved");
});

test("production rejects localhost, loopback, and staging", () => {
  assert.equal(safeCentralReturn("http://localhost:3000/my"), null);
  assert.equal(safeCentralReturn("http://127.0.0.1:3000/my", "production"), null);
  assert.equal(safeCentralReturn("http://[::1]:3000/my", "production"), null);
  assert.equal(safeCentralReturn("https://conumers-trust-hub.vercel.app/my"), null);
  assert.equal(safeCentralReturn("https://conumers-trust-hub.vercel.app/my", "production"), null);
  assert.equal(safeCentralReturn("http://localhost:3000/my", "development"), "http://localhost:3000/my");
  assert.equal(safeCentralReturn("http://127.0.0.1:3000/my/you", "test"), "http://127.0.0.1:3000/my/you");
  assert.equal(
    safeCentralReturn("https://conumers-trust-hub.vercel.app/my/profile-save", "preview"),
    "https://conumers-trust-hub.vercel.app/my/profile-save",
  );
  assert.equal(safeCentralReturn("http://localhost:3000/my", "preview"), null);
  assert.equal(safeCentralReturn("https://conumers-trust-hub.vercel.app/my", "development"), null);
  assert.equal(centralReturnRuntime({ NODE_ENV: "production", VERCEL_ENV: "preview" }), "preview");
  assert.equal(centralReturnRuntime({ NODE_ENV: "production" }), "production");
  assert.equal(centralReturnRuntime({}), "production");
});
