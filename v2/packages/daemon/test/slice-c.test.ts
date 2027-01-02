import { describe, expect, it } from "vitest";
import { createApiServer } from "../src/api/server.js";
import { chooseCv } from "../src/cvs.js";
import { mergeContacts, peopleView, undoMerge } from "../src/people.js";
import { seedSample } from "../src/seed/sample.js";
import { providerAccount } from "../src/secrets/keychain.js";
import { acknowledgeRedaction, applySettingsPatch, loadSettings } from "../src/settings.js";
import { continueDailyRun, runDaily } from "../src/workflows/daily-run.js";
import { tempRuntime } from "./helpers.js";

describe("slice C people and CVs", () => {
  it("merges contacts only on an exact email match and can undo", () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      const left = runtime.store.upsertContact({
        email: "sarah.chen@example.com",
        name: "Sarah Chen",
      });
      const right = runtime.store.upsertContact({
        email: "Sarah.Chen@example.com",
        name: null,
      });
      const other = runtime.store.upsertContact({
        email: "other@example.com",
        name: "Other",
      });
      expect(() => mergeContacts(runtime.store, left.id, other.id)).toThrow(/matches exactly/);
      const merged = mergeContacts(runtime.store, left.id, right.id);
      expect(runtime.store.listContacts()).toHaveLength(2);
      undoMerge(runtime.store, merged.mergeId);
      expect(runtime.store.listContacts()).toHaveLength(3);
      expect(peopleView(runtime.store).every((person) => person.name !== "guessed")).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("records which CV a role uses and why", () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      const fallback = runtime.store.upsertCvVariant({
        name: "General CV",
        text: "General experience",
        fallback: true,
      }) as { id: string };
      const architect = runtime.store.upsertCvVariant({
        name: "Architect CV",
        text: "Architecture experience",
        roleType: "architect",
      }) as { id: string };
      const role = runtime.store.upsertRole({
        company_name: "Northwind",
        title: "Principal Architect",
      });
      const chosen = chooseCv(runtime.store, role);
      expect(chosen.id).toBe(architect.id);
      expect(chosen.reason).toMatch(/architect/i);
      applySettingsPatch(runtime.store, { cvDefaults: { architect: architect.id } });
      expect(chooseCv(runtime.store, role).id).toBe(architect.id);
      expect(chosen.reason).toMatch(/Default CV/);
      runtime.store.upsertRole({
        ...role,
        cv_id: fallback.id,
        cv_reason: "Chosen for this role",
      });
      const overridden = chooseCv(runtime.store, runtime.store.getRole(role.id)!);
      expect(overridden.id).toBe(fallback.id);
      expect(overridden.reason).toBe("Chosen for this role");
      expect(loadSettings(runtime.store).onboardingComplete).toBe(false);
    } finally {
      cleanup();
    }
  });

  it("keeps local-only mode and onboarding choices when sample data loads", () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      applySettingsPatch(runtime.store, {
        localOnly: true,
        displayName: "Christos",
        targetRoles: "Security architect",
        onboardingComplete: false,
      });
      seedSample(runtime.store);
      const settings = loadSettings(runtime.store);
      expect(settings.localOnly).toBe(true);
      expect(settings.displayName).toBe("Christos");
      expect(settings.targetRoles).toBe("Security architect");
      expect(settings.onboardingComplete).toBe(false);
    } finally {
      cleanup();
    }
  });

  it("skips live Google browser checks in tests when the API is not connected", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      const { runDaily } = await import("../src/workflows/daily-run.js");
      const receipt = await runDaily({
        store: runtime.store,
        secrets: runtime.secrets,
        gate: runtime.gate,
        registry: runtime.registry,
        profileDir: runtime.paths.browserProfileDir,
        sweep: async () => ({ stored: 0, skipped: 0, roles: [], errors: [] }),
      });
      const sync = receipt.steps.find((step) => step.id === "sync");
      expect(sync?.status).toBe("skipped");
      expect(sync?.error).toBeNull();
      expect(receipt.sent).toBe(0);
    } finally {
      cleanup();
    }
  });

  it("updates the run row when a paused daily run continues", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      applySettingsPatch(runtime.store, {
        localOnly: false,
        providers: { anthropic: { enabled: true } },
        taskModels: {
          cvFit: { provider: "anthropic", model: "claude-sonnet", tier: "strong" },
          morningBrief: { provider: "anthropic", model: "claude-sonnet", tier: "fast" },
          draft: { provider: "anthropic", model: "claude-sonnet", tier: "strong" },
        },
      });
      await runtime.secrets.set(providerAccount("anthropic"), "test-key");
      runtime.store.upsertCvVariant({
        name: "General CV",
        text: "Alex Carter. Security architect.",
        fallback: true,
      });
      runtime.store.upsertRole({
        company_name: "Northwind",
        title: "Security Architect",
        status: "proposed",
      });
      const deps = {
        store: runtime.store,
        secrets: runtime.secrets,
        gate: runtime.gate,
        registry: runtime.registry,
        profileDir: runtime.paths.browserProfileDir,
        sweep: async () => ({ stored: 0, skipped: 0, roles: [], errors: [] }),
      };
      const paused = await runDaily(deps);
      expect(paused.steps.some((step) => step.status === "needs-review")).toBe(true);
      expect(runtime.store.latestRun()?.status).toBe("needs-review");
      acknowledgeRedaction(runtime.store, "anthropic");
      await continueDailyRun(deps);
      expect(runtime.store.latestRun()?.status).not.toBe("needs-review");
    } finally {
      cleanup();
    }
  });

  it("rejects a Claude model saved for OpenAI", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      const response = await fetch(`http://127.0.0.1:${address.port}/v1/settings`, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${runtime.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          localOnly: false,
          taskModels: {
            cvFit: { provider: "openai", model: "claude-sonnet-4", tier: "strong" },
          },
        }),
      });
      expect(response.status).toBe(400);
      const body = (await response.json()) as { error?: string };
      expect(body.error).toBe("claude-sonnet-4 isn't an OpenAI model. Pick an OpenAI model.");
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });

  it("rejects unknown CV ids in cvDefaults", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      const response = await fetch(`http://127.0.0.1:${address.port}/v1/settings`, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${runtime.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ cvDefaults: { architect: "cv_missing" } }),
      });
      expect(response.status).toBe(400);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });
});
