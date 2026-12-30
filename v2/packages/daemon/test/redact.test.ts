import { describe, expect, it } from "vitest";
import {
  redactPersonalDetails,
  restorePersonalDetails,
  restoreValue,
} from "../src/providers/redact.js";

describe("reversible redaction", () => {
  it("replaces emails, phones, addresses, ids, and known names, then restores them", () => {
    const source =
      "Alex Carter lives at 14 King Street. Email alex.carter@example.com or call +971 50 123 4567. Passport: A1234567.";
    const redacted = redactPersonalDetails(source, ["Alex Carter"]);
    expect(redacted.text).not.toContain("alex.carter@example.com");
    expect(redacted.text).not.toContain("Alex Carter");
    expect(redacted.text).not.toContain("14 King Street");
    expect(redacted.text).not.toContain("+971 50 123 4567");
    expect(redacted.text).toMatch(/\[\[JS_EMAIL_1\]\]/);
    expect(restorePersonalDetails(redacted.text, redacted.map)).toBe(source);
  });

  it("does not treat a short name as a substring of another word", () => {
    const redacted = redactPersonalDetails("Annex interview with Ann", ["Ann"]);
    expect(redacted.text).toContain("Annex");
    expect(redacted.text).not.toMatch(/\bAnn\b/);
    expect(restorePersonalDetails(redacted.text, redacted.map)).toBe("Annex interview with Ann");
  });

  it("reuses one placeholder for the same email and restores nested model output", () => {
    const redacted = redactPersonalDetails(
      "Write to Sam@Example.com and again to sam@example.com",
      [],
    );
    expect(redacted.text.match(/\[\[JS_EMAIL_/g)?.length).toBe(2);
    expect(Object.keys(redacted.map)).toHaveLength(1);
    const restored = restoreValue(
      { detail: "Reply to [[JS_EMAIL_1]]", nested: ["[[JS_EMAIL_1]]"] },
      redacted.map,
    );
    expect(restored.detail).toBe("Reply to Sam@Example.com");
    expect(restored.nested[0]).toBe("Sam@Example.com");
  });

  it("leaves ordinary role text alone", () => {
    const source = "Principal Security Architect in Dubai, hybrid, 12 years experience.";
    const redacted = redactPersonalDetails(source, ["Alex Carter"]);
    expect(redacted.text).toBe(source);
    expect(redacted.map).toEqual({});
  });
});
