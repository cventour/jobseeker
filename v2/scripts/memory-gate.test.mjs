import assert from "node:assert/strict";
import test from "node:test";
import { evaluateMemoryGate } from "./memory-gate.mjs";

const runnerSeries = [
  { atMs: 5000, totalMb: 351.2, totalPrivateMb: 141 },
  { atMs: 10000, totalMb: 348.1, totalPrivateMb: 133.1 },
  { atMs: 15000, totalMb: 347.2, totalPrivateMb: 133.7 },
  { atMs: 20000, totalMb: 347, totalPrivateMb: 133.7 },
  { atMs: 30000, totalMb: 127.7, totalPrivateMb: 134.7 },
  { atMs: 45000, totalMb: 131.5, totalPrivateMb: 134.7 },
  { atMs: 60000, totalMb: 168.5, totalPrivateMb: 132.3 },
];

test("a high early working set passes when private bytes and the 60s working set stay under 300 MB", () => {
  const result = evaluateMemoryGate(runnerSeries);
  assert.equal(result.ok, true);
  assert.equal(result.peakPrivateMb, 141);
  assert.equal(result.workingSetAt60Mb, 168.5);
});

test("peak private bytes at or above 300 MB fail", () => {
  const samples = runnerSeries.map((sample) =>
    sample.atMs === 15000 ? { ...sample, totalPrivateMb: 300 } : sample,
  );
  const result = evaluateMemoryGate(samples);
  assert.equal(result.ok, false);
  assert.match(result.reason, /Peak private bytes were 300 MB/);
});

test("working set at the 60s sample at or above 300 MB fails", () => {
  const samples = runnerSeries.map((sample) =>
    sample.atMs === 60000 ? { ...sample, totalMb: 300 } : sample,
  );
  const result = evaluateMemoryGate(samples);
  assert.equal(result.ok, false);
  assert.match(result.reason, /Working set at 60s was 300 MB/);
});

test("a missing 60s sample fails", () => {
  const result = evaluateMemoryGate(runnerSeries.filter((sample) => sample.atMs !== 60000));
  assert.equal(result.ok, false);
  assert.match(result.reason, /60s/);
});
