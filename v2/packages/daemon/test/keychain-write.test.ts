import { describe, expect, it } from "vitest";
import {
  MemorySecretStore,
  sameStoredSecret,
  windowsWriteScript,
} from "../src/secrets/keychain.js";

describe("keychain writes", () => {
  it("treats rewriting the same provider key as a no-op", async () => {
    const store = new MemorySecretStore();
    await store.set("provider:openai", "sk-same");
    expect(sameStoredSecret(await store.get("provider:openai"), "sk-same")).toBe(true);
    expect(sameStoredSecret(await store.get("provider:openai"), "sk-other")).toBe(false);
  });

  it("makes a Windows rewrite overwrite the same target and reports the last error code", () => {
    const script = windowsWriteScript("provider:openai");
    expect(script).toContain("CredDelete");
    expect(script).toContain("GetLastWin32Error");
    expect(script).toContain("JOBSEEKER_CRED_ERROR");
    expect(script).not.toContain("sk-");
  });
});
