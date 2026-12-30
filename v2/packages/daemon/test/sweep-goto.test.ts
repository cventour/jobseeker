import { describe, expect, it } from "vitest";
import { readOnlyGoto } from "../src/browser/adapters.js";

describe("read-only navigation retries", () => {
  it("uses the injected timeout and does not wait on real backoff after a hung page", async () => {
    const timeouts: number[] = [];
    const sleeps: number[] = [];
    const page = {
      goto: async (_url: string, options: { timeout: number }) => {
        timeouts.push(options.timeout);
        throw new Error("page hung");
      },
    };

    await expect(
      readOnlyGoto(page as never, "http://127.0.0.1/jobs/hang", 0, {
        pageTimeoutMs: 25,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      }),
    ).rejects.toThrow(/hung/);

    expect(timeouts).toEqual([25, 25, 25]);
    expect(sleeps).toEqual([]);
  });

  it("backs off through the injected clock after 429 responses", async () => {
    const sleeps: number[] = [];
    let calls = 0;
    const page = {
      goto: async () => {
        calls += 1;
        return { status: () => 429 };
      },
    };

    await expect(
      readOnlyGoto(page as never, "http://127.0.0.1/jobs/busy", 0, {
        pageTimeoutMs: 25,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      }),
    ).rejects.toThrow(/Could not read/);

    expect(calls).toBe(3);
    expect(sleeps).toEqual([1000, 2000, 4000]);
  });
});
