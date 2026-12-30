import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { importV07 } from "../src/import/v07.js";
import { tempRuntime } from "./helpers.js";

const exampleDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../data/.example",
);

describe("v0.7 importer", () => {
  it("imports the committed example Markdown layout", () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      const report = importV07(runtime.store, exampleDir);
      expect(report.roles).toBeGreaterThan(0);
      expect(report.applications).toBeGreaterThan(0);
      expect(report.contacts).toBeGreaterThan(0);
      expect(report.tasks).toBeGreaterThan(0);
      expect(runtime.store.getRole("prop_nw11")?.company_name).toBe("Northwind Security");
      expect(runtime.store.listApplications().some((row) => row.id === "app_nw01")).toBe(true);
      expect(runtime.store.search("Northwind").length).toBeGreaterThan(0);
      expect(report.boards).toBeGreaterThan(0);
      expect(report.watermarks).toBeGreaterThan(0);
      expect(runtime.store.listApprovals().every((row) => row.status === "pending")).toBe(true);
    } finally {
      cleanup();
    }
  });
});
