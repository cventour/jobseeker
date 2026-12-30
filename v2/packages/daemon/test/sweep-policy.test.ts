import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { assertSweepUrl, isBlockedAddress } from "../src/browser/hosts.js";
import { delayForHost } from "../src/browser/pace.js";
import { missedRunDue } from "../src/workflows/schedule.js";
import { withRunLock } from "../src/workflows/run-lock.js";
import { tempRuntime } from "./helpers.js";

describe("sweep host policy", () => {
  it("allows the same registrable domain over https and refuses other hosts", async () => {
    const publicLookup = async () => ["8.8.8.8"];
    await expect(
      assertSweepUrl(
        "https://jobs.example.com/opening",
        "https://careers.example.com/jobs",
        {},
        publicLookup,
      ),
    ).resolves.toBeInstanceOf(URL);
    await expect(
      assertSweepUrl(
        "https://evil.example/jobs/1",
        "https://careers.example.com/jobs",
        {},
        publicLookup,
      ),
    ).rejects.toThrow(/stay on/);
  });

  it("refuses http, loopback, private, link-local, and .local hosts", async () => {
    await expect(
      assertSweepUrl(
        "http://careers.example.com/jobs",
        "https://careers.example.com/jobs",
        {},
        async () => ["8.8.8.8"],
      ),
    ).rejects.toThrow(/https/);
    await expect(
      assertSweepUrl("https://127.0.0.1/jobs", "https://127.0.0.1/jobs"),
    ).rejects.toThrow(/private|local/);
    await expect(
      assertSweepUrl("https://printer.local/jobs", "https://printer.local/jobs"),
    ).rejects.toThrow(/local/);
    expect(isBlockedAddress("10.0.0.8")).toBe(true);
    expect(isBlockedAddress("192.168.1.4")).toBe(true);
    expect(isBlockedAddress("169.254.1.1")).toBe(true);
    expect(isBlockedAddress("8.8.8.8")).toBe(false);
  });

  it("uses a 2 to 5 second per-host delay", () => {
    expect(delayForHost(() => 0)).toBe(2000);
    expect(delayForHost(() => 0.999)).toBeGreaterThanOrEqual(2000);
    expect(delayForHost(() => 0.999)).toBeLessThanOrEqual(5000);
  });
});

describe("daily run lock and catch-up", () => {
  it("rejects a second run while the lock is held", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      let release: () => void = () => undefined;
      const held = withRunLock(
        runtime.paths.home,
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      await expect(withRunLock(runtime.paths.home, async () => "nope")).rejects.toThrow(
        /already in progress/,
      );
      release();
      await held;
      expect(fs.existsSync(`${runtime.paths.home}/daily-run.lock`)).toBe(false);
    } finally {
      cleanup();
    }
  });

  it("catches up a missed run only inside the window", () => {
    const now = new Date("2026-12-30T06:00:00Z");
    expect(missedRunDue("08:00", "Asia/Dubai", null, now)).toBe(true);
    expect(missedRunDue("08:00", "Asia/Dubai", "2026-12-30", now)).toBe(false);
    const late = new Date("2026-12-30T16:00:00Z");
    expect(missedRunDue("08:00", "Asia/Dubai", null, late)).toBe(false);
  });
});
