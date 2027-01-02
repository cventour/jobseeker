import { describe, expect, it } from "vitest";
import { dailyRunSummary } from "./daily-run-summary";

describe("daily run sync summary", () => {
  it("shows the Google sign-in message when sync failed while signed out", () => {
    expect(
      dailyRunSummary({
        id: "sync",
        status: "failed",
        error: "Sign in to Google in the JobSeeker browser",
        result: {
          gmail: {
            stored: 0,
            error: "Sign in to Google in the JobSeeker browser",
            detail: "Sign in to Google in the JobSeeker browser",
          },
          calendar: {
            stored: 0,
            error: "Sign in to Google in the JobSeeker browser",
            detail: "Sign in to Google in the JobSeeker browser",
          },
        },
      }),
    ).toBe("Sign in to Google in the JobSeeker browser");
  });

  it("keeps the synced counts when Google sync succeeded", () => {
    expect(
      dailyRunSummary({
        id: "sync",
        status: "ok",
        error: null,
        result: {
          gmail: { stored: 2 },
          calendar: { stored: 1 },
        },
      }),
    ).toBe("2 threads synced, 1 events synced");
  });
});
