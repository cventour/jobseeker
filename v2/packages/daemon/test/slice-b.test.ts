import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { sweepBoards } from "../src/browser/sweep.js";
import { applySettingsPatch } from "../src/settings.js";
import { runDaily, retryDailyStep } from "../src/workflows/daily-run.js";
import { tempRuntime } from "./helpers.js";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

async function serveFixtures(): Promise<{ base: string; close: () => Promise<void> }> {
  let applied = 0;
  const server = http.createServer((req, res) => {
    if (req.url === "/applied") {
      applied += 1;
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.url === "/jobs/hang") return;
    const file =
      req.url === "/linkedin-jobs"
        ? "linkedin-results.html"
        : req.url === "/careers"
          ? "careers-index.html"
          : req.url === "/jobs/jsonld"
            ? "job-jsonld.html"
            : req.url === "/jobs/microdata"
              ? "job-microdata.html"
              : req.url === "/jobs/opengraph"
                ? "job-opengraph.html"
                : req.url === "/jobs/plain" || req.url === "/jobs/architect"
                  ? "job-plain.html"
                  : req.url === "/careers-plain"
                    ? "careers-plain.html"
                    : req.url === "/write-attempt"
                      ? "write-attempt.html"
                      : req.url === "/careers-partial"
                        ? "careers-partial.html"
                        : "";
    if (!file) {
      res.writeHead(404);
      res.end("missing");
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(fs.readFileSync(path.join(fixtures, file)));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return {
    base: `http://127.0.0.1:${address.port}`,
    applied: () => applied,
    close: () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}

describe("browser sweeps", () => {
  it("reads LinkedIn Jobs and a careers page without applying", { timeout: 30000 }, async () => {
    const site = await serveFixtures();
    const { runtime, cleanup } = tempRuntime();
    try {
      const result = await sweepBoards({
        store: runtime.store,
        settings: applySettingsPatch(runtime.store, {}),
        profileDir: runtime.paths.browserProfileDir,
        urls: [`${site.base}/linkedin-jobs`, `${site.base}/careers`],
        policy: { allowPrivateHosts: true },
        paceMs: 0,
      });
      expect(result.stored).toBe(6);
      expect(
        runtime.store
          .listRoles()
          .map((role) => role.title)
          .sort(),
      ).toEqual([
        "Cloud Security Architect",
        "Cloud Security Engineer",
        "Detection Engineer",
        "Principal Architect",
        "Security Architect",
        "Staff Security Engineer",
      ]);
      const plain = runtime.store.listRoles().find((role) => role.title === "Principal Architect");
      expect(plain?.company_name).toBeTruthy();
      expect(plain?.location).toBe("unknown");
      expect(runtime.store.listApprovals()).toHaveLength(0);
      expect(site.applied()).toBe(0);
    } finally {
      cleanup();
      await site.close();
    }
  });
});

describe("sweep safety", () => {
  it(
    "keeps earlier roles when a later job page fails, and reads JSON-LD",
    { timeout: 30000 },
    async () => {
      const site = await serveFixtures();
      const { runtime, cleanup } = tempRuntime();
      try {
        const partial = await sweepBoards({
          store: runtime.store,
          settings: applySettingsPatch(runtime.store, {}),
          profileDir: runtime.paths.browserProfileDir,
          urls: [`${site.base}/careers-partial`],
          policy: { allowPrivateHosts: true },
          paceMs: 0,
          pageTimeoutMs: 2000,
          sleep: async () => undefined,
        });
        expect(partial.roles.some((role) => role.title === "Principal Architect")).toBe(true);
        expect(partial.roles.find((role) => role.title === "Principal Architect")?.location).toBe(
          "unknown",
        );
        expect(partial.errors.length).toBeGreaterThan(0);

        const plain = await sweepBoards({
          store: runtime.store,
          settings: applySettingsPatch(runtime.store, {}),
          profileDir: runtime.paths.browserProfileDir,
          urls: [`${site.base}/careers-plain`],
          policy: { allowPrivateHosts: true },
          paceMs: 0,
          pageTimeoutMs: 2000,
          sleep: async () => undefined,
        });
        expect(
          plain.roles.some(
            (role) => role.title === "Principal Architect" && role.location === "unknown",
          ),
        ).toBe(true);
        expect(plain.errors.some((item) => item.url.includes("evil.example"))).toBe(true);
      } finally {
        cleanup();
        await site.close();
      }
    },
  );

  it("blocks form posts and fetch writes during a sweep", { timeout: 30000 }, async () => {
    const site = await serveFixtures();
    const { runtime, cleanup } = tempRuntime();
    try {
      await sweepBoards({
        store: runtime.store,
        settings: applySettingsPatch(runtime.store, {}),
        profileDir: runtime.paths.browserProfileDir,
        urls: [`${site.base}/write-attempt`],
        policy: { allowPrivateHosts: true },
        paceMs: 0,
      });
      expect(site.applied()).toBe(0);
    } finally {
      cleanup();
      await site.close();
    }
  });
});

describe("daily run", () => {
  it("records each step, continues after a failed connector, and leaves drafts in Approvals", async () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      applySettingsPatch(runtime.store, { googleClientId: "client-fixture" });
      runtime.store.upsertRole({
        company_name: "Northwind",
        title: "Security Architect",
        status: "proposed",
      });
      const receipt = await runDaily({
        store: runtime.store,
        secrets: runtime.secrets,
        gate: runtime.gate,
        registry: runtime.registry,
        profileDir: runtime.paths.browserProfileDir,
        sweep: async () => ({ stored: 0, skipped: 0, roles: [], errors: [] }),
      });
      expect(receipt.steps.map((step) => step.id)).toEqual([
        "sync",
        "sweep",
        "linkedin",
        "whatsapp",
        "fit",
        "brief",
        "drafts",
      ]);
      expect(receipt.steps.every((step) => step.durationMs >= 0)).toBe(true);
      const sync = receipt.steps.find((step) => step.id === "sync");
      expect(sync?.status).toBe("failed");
      expect(sync?.error).toContain("not connected");
      expect(receipt.steps.find((step) => step.id === "brief")?.status).toBe("ok");
      expect(receipt.steps.find((step) => step.id === "drafts")?.status).toBe("ok");
      expect(receipt.sent).toBe(0);
      const pending = runtime.store.listApprovals().filter((row) => row.status === "pending");
      expect(pending.length).toBeGreaterThan(0);
      expect(pending.every((row) => row.status === "pending")).toBe(true);

      const retried = await retryDailyStep(
        {
          store: runtime.store,
          secrets: runtime.secrets,
          gate: runtime.gate,
          registry: runtime.registry,
          profileDir: runtime.paths.browserProfileDir,
          sweep: async () => ({ stored: 0, skipped: 0, roles: [], errors: [] }),
        },
        "sweep",
      );
      expect(retried.steps.find((step) => step.id === "sweep")?.status).toBe("ok");
    } finally {
      cleanup();
    }
  });
});
