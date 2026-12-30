import { describe, expect, it } from "vitest";
import { chooseCv } from "../src/cvs.js";
import { mergeContacts, peopleView, undoMerge } from "../src/people.js";
import { seedSample } from "../src/seed/sample.js";
import { applySettingsPatch, loadSettings } from "../src/settings.js";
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

  it("skips Google sync when no client id is set", async () => {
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
});
