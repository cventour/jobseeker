import { describe, expect, it } from "vitest";
import {
  expandKnownNames,
  namesFromCv,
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
    expect(restorePersonalDetails(redacted.text, redacted.map)).toBe(source);
  });

  it("does not treat a short name as a substring of another word", () => {
    const redacted = redactPersonalDetails("Annex interview with Ann", ["Ann"]);
    expect(redacted.text).toContain("Annex");
    expect(redacted.text).not.toMatch(/(?<![\p{L}\p{N}])Ann(?![\p{L}\p{N}])/u);
    expect(restorePersonalDetails(redacted.text, redacted.map)).toBe("Annex interview with Ann");
  });

  it("redacts Greek names, accent variants, name parts, and Latin transliterations", () => {
    const source = "Ο Χρήστος Βεντούρης και ο Christos μίλησαν. Ο χρηστος έστειλε βιογραφικό.";
    const redacted = redactPersonalDetails(source, ["Χρήστος Βεντούρης"]);
    expect(redacted.text).not.toContain("Χρήστος");
    expect(redacted.text).not.toContain("Βεντούρης");
    expect(redacted.text).not.toContain("Christos");
    expect(redacted.text).not.toContain("χρηστος");
    expect(restorePersonalDetails(redacted.text, redacted.map)).toBe(source);
    expect(expandKnownNames(["Χρήστος Βεντούρης"])).toEqual(
      expect.arrayContaining(["Χρήστος", "Βεντούρης", "christos", "ventouris"]),
    );
  });

  it("redacts UAE and Greek addresses, profile URLs, birth dates, and non-ASCII emails", () => {
    const source = [
      "Villa 12, Marina Tower, Dubai",
      "PO Box 12345",
      "Οδός Ερμού 12",
      "ΤΚ 105 63",
      "https://www.linkedin.com/in/christos-ventouris",
      "Date of birth: 14/03/1988",
      "χρήστος@παράδειγμα.ελ",
    ].join(" | ");
    const redacted = redactPersonalDetails(source);
    expect(redacted.text).not.toContain("Villa 12");
    expect(redacted.text).not.toContain("PO Box 12345");
    expect(redacted.text).not.toContain("Οδός Ερμού 12");
    expect(redacted.text).not.toContain("ΤΚ 105 63");
    expect(redacted.text).not.toContain("linkedin.com/in/christos-ventouris");
    expect(redacted.text).not.toContain("14/03/1988");
    expect(redacted.text).not.toContain("χρήστος@παράδειγμα.ελ");
    expect(restorePersonalDetails(redacted.text, redacted.map)).toBe(source);
  });

  it("labels Emirates ID, AFM, and unlabeled passport numbers as ids rather than phones", () => {
    const source =
      "Emirates ID 784-1988-1234567-1, ΑΦΜ 123456789, passport X1234567, phone +30 210 123 4567";
    const redacted = redactPersonalDetails(source);
    const kinds = Object.keys(redacted.map).map((token) => token.split("_")[2]);
    expect(redacted.text).not.toContain("784-1988-1234567-1");
    expect(redacted.text).not.toContain("123456789");
    expect(redacted.text).not.toContain("X1234567");
    expect(kinds.filter((kind) => kind === "ID").length).toBeGreaterThanOrEqual(3);
    expect(redacted.text).toContain("[[JS_");
    expect(Object.values(redacted.map)).toContain("+30 210 123 4567");
  });

  it("uses a per-call nonce and restores only tokens from that call", () => {
    const first = redactPersonalDetails("Write to Sam@Example.com", []);
    const second = redactPersonalDetails("Write to Sam@Example.com", []);
    expect(first.nonce).not.toBe(second.nonce);
    const foreign = Object.keys(first.map)[0] ?? "";
    expect(restorePersonalDetails(`keep ${foreign}`, second.map)).toBe(`keep ${foreign}`);
    const restored = restoreValue({ detail: Object.keys(first.map)[0] }, first.map);
    expect(restored.detail).toBe("Sam@Example.com");
  });

  it("redacts an area, number, and emirate tail after a villa", () => {
    const source = "Villa 12, Al Barsha 2, Dubai";
    const redacted = redactPersonalDetails(source);
    expect(redacted.text).not.toContain("Al Barsha 2, Dubai");
    const withoutNumber = redactPersonalDetails("Al Barsha, Dubai");
    expect(withoutNumber.text).not.toContain("Al Barsha, Dubai");
    expect(redacted.text).not.toContain("Villa 12");
    expect(restorePersonalDetails(redacted.text, redacted.map)).toBe(source);
  });

  it("redacts Greek genitive and vocative endings of a known name", () => {
    const source = "Πες στον Χρήστο και στον Βεντούρη ότι το βιογραφικό του Χρήστου έφτασε.";
    const redacted = redactPersonalDetails(source, ["Χρήστος Βεντούρης"]);
    expect(redacted.text).not.toContain("Χρήστο");
    expect(redacted.text).not.toContain("Χρήστου");
    expect(redacted.text).not.toContain("Βεντούρη");
    expect(restorePersonalDetails(redacted.text, redacted.map)).toBe(source);
  });

  it("redacts free-text dates of birth near birth keywords", () => {
    const source = "born 17/07/2006. DOB 17.07.2006. Date of birth 17 July 2006.";
    const redacted = redactPersonalDetails(source);
    expect(redacted.text).not.toContain("17/07/2006");
    expect(redacted.text).not.toContain("17.07.2006");
    expect(redacted.text).not.toContain("17 July 2006");
    expect(restorePersonalDetails(redacted.text, redacted.map)).toBe(source);
  });

  it("leaves ordinary role text alone", () => {
    const source = "Principal Security Architect in Dubai, hybrid, 12 years experience.";
    const redacted = redactPersonalDetails(source, ["Alex Carter"]);
    expect(redacted.text).toBe(source);
    expect(redacted.map).toEqual({});
  });

  it("does not mask skill words that happen to be part of a profile name", () => {
    const source = "Cloud security and Multi-cloud architecture. Cloud User reviewed it.";
    const redacted = redactPersonalDetails(source, ["Cloud User"]);
    expect(redacted.text).toContain("Cloud security");
    expect(redacted.text).toContain("Multi-cloud");
    expect(redacted.text).not.toContain("Cloud User");
    expect(restorePersonalDetails(redacted.text, redacted.map)).toBe(source);
  });

  it("detects a person name in the CV header, a Name line, and a sign-off", () => {
    expect(namesFromCv("Alex Carter. 12+ years cybersecurity architecture.")).toEqual([
      "Alex Carter",
    ]);
    expect(namesFromCv("Name: Priya Shah\nSecurity architect")).toEqual(["Priya Shah"]);
    expect(namesFromCv("Experience\nThanks, Jordan Hale")).toEqual(["Jordan Hale"]);
    const redacted = redactPersonalDetails(
      "CV: Alex Carter. Cloud security lead.",
      namesFromCv("Alex Carter. 12+ years cybersecurity architecture."),
    );
    expect(redacted.text).not.toContain("Alex Carter");
    expect(redacted.text).toContain("Cloud security");
  });
});
