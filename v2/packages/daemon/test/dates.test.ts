import { describe, expect, it } from "vitest";
import { tomorrowYmd, zonedYmd } from "../src/dates.js";

describe("snooze calendar dates", () => {
  it("uses the Dubai calendar day just after local midnight", () => {
    const at = new Date("2026-12-30T21:00:00.000Z"); // 01:00 on 31 Dec in Dubai
    expect(zonedYmd("Asia/Dubai", at)).toBe("2026-12-31");
    expect(tomorrowYmd("Asia/Dubai", at)).toBe("2027-01-01");
  });

  it("uses the Los Angeles calendar day late in the evening", () => {
    const at = new Date("2026-12-31T07:30:00.000Z"); // 23:30 on 30 Dec in Los Angeles
    expect(zonedYmd("America/Los_Angeles", at)).toBe("2026-12-30");
    expect(tomorrowYmd("America/Los_Angeles", at)).toBe("2026-12-31");
  });
});
