import assert from "node:assert/strict";
import test from "node:test";
import { macosCiVerdict } from "./macos-ci-verdict.mjs";

test("a successful macOS attempt passes", () => {
  assert.deepEqual(macosCiVerdict(["success", "skipped", "skipped"]), {
    ok: true,
    status: "passed",
  });
});

test("a later retry can pass after earlier attempts never got a runner", () => {
  assert.deepEqual(macosCiVerdict(["cancelled", "success", "skipped"]), {
    ok: true,
    status: "passed",
  });
});

test("a real macOS failure fails the verdict", () => {
  assert.deepEqual(macosCiVerdict(["failure", "skipped", "skipped"]), {
    ok: false,
    status: "failed",
  });
});

test("three cancelled attempts are macOS unverified, not a failure", () => {
  assert.deepEqual(macosCiVerdict(["cancelled", "cancelled", "cancelled"]), {
    ok: true,
    status: "macOS unverified",
  });
});

test("abandoned attempts with no runner are macOS unverified", () => {
  assert.deepEqual(macosCiVerdict(["abandoned", "abandoned", "abandoned"]), {
    ok: true,
    status: "macOS unverified",
  });
});

test("a retry after an abandoned attempt can pass", () => {
  assert.deepEqual(macosCiVerdict(["abandoned", "success", "skipped"]), {
    ok: true,
    status: "passed",
  });
});
