import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { tempRuntime } from "./helpers.js";

describe("store", () => {
  it("persists roles and finds them with FTS5", () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      runtime.store.upsertCompany({ id: "co_northwind", name: "Northwind Security" });
      runtime.store.upsertRole({
        id: "role_psa",
        company_name: "Northwind Security",
        title: "Principal Security Architect",
        location: "Dubai / Hybrid",
        description: "Cloud security architecture and Zero Trust",
      });
      const hits = runtime.store.search("Zero Trust");
      expect(hits.some((hit) => hit.entity_id === "role_psa")).toBe(true);
      expect(runtime.store.getRole("role_psa")?.title).toBe("Principal Security Architect");
      expect(runtime.store.getProfile().display_name).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("writes a human-readable Markdown mirror", () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      runtime.store.upsertRole({
        id: "role_psa",
        company_name: "Northwind Security",
        title: "Principal Security Architect",
      });
      runtime.mirror();
      const file = path.join(runtime.paths.mirrorDir, "roles", "role_psa.md");
      expect(fs.existsSync(file)).toBe(true);
      expect(fs.readFileSync(file, "utf8")).toContain("Principal Security Architect");
    } finally {
      cleanup();
    }
  });
});
