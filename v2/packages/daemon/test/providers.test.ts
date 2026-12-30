import { describe, expect, it } from "vitest";
import { CvFitResultSchema, MorningBriefResultSchema } from "@jobseeker/core";
import { MockProvider } from "../src/providers/mock.js";
import { ProviderRegistry } from "../src/providers/registry.js";
import { MemorySecretStore } from "../src/secrets/keychain.js";
import { DEFAULT_SETTINGS } from "../src/settings.js";
import { reviewCvFit } from "../src/workflows/cv-fit.js";
import { seedSample } from "../src/seed/sample.js";
import { tempRuntime } from "./helpers.js";

describe("provider adapter", () => {
  it("returns schema-validated structured output from the mock provider", async () => {
    const mock = new MockProvider();
    const fit = await mock.completeStructured({
      system: "score",
      user: "role",
      model: "mock-strong",
      dataCategories: ["cv", "role"],
      schema: CvFitResultSchema,
      schemaName: "cvFit",
    });
    expect(fit.matchPercent).toBe(91);
    const brief = await mock.completeStructured({
      system: "brief",
      user: "snapshot",
      model: "mock-fast",
      dataCategories: ["task"],
      schema: MorningBriefResultSchema,
      schemaName: "morningBrief",
    });
    expect(brief.needsYou.length).toBe(3);
  });

  it("blocks cloud providers in local-only mode", async () => {
    const registry = new ProviderRegistry(
      () => ({ ...DEFAULT_SETTINGS, localOnly: true }),
      new MemorySecretStore(),
    );
    await expect(registry.create("anthropic")).rejects.toThrow(/Local-only/);
  });

  it("audits CV fit model calls with provider, model, and data categories", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      seedSample(runtime.store);
      await reviewCvFit(runtime.store, runtime.registry, DEFAULT_SETTINGS, "role_northwind_psa");
      const audit = runtime.store.listAudit();
      const call = audit.find((row) => row.type === "model-call");
      expect(call?.provider).toBe("mock");
      expect(call?.model).toBe("mock-strong");
      expect(call?.data_categories).toContain("cv");
    } finally {
      cleanup();
    }
  });
});
