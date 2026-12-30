import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

function requestWithHost(port: number, host: string, token: string): Promise<{ status: number }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/v1/health",
        headers: { authorization: `Bearer ${token}`, host },
      },
      (res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0 });
      },
    );
    req.on("error", reject);
    req.end();
  });
}
import { describe, expect, it } from "vitest";
import { createApiServer } from "../src/api/server.js";
import { importV07 } from "../src/import/v07.js";
import { writeMarkdownMirror } from "../src/mirror/markdown.js";
import { ProviderRegistry } from "../src/providers/registry.js";
import { MemorySecretStore } from "../src/secrets/keychain.js";
import { DEFAULT_SETTINGS } from "../src/settings.js";
import { seedSample } from "../src/seed/sample.js";
import { tempRuntime } from "./helpers.js";

async function listen(server: ReturnType<typeof createApiServer>): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return address.port;
}

describe("token, origin, and host checks", () => {
  it("never sets a token cookie on an unauthenticated GET", async () => {
    const { runtime, cleanup } = tempRuntime();
    const uiDir = fs.mkdtempSync(path.join(os.tmpdir(), "js-ui-"));
    fs.writeFileSync(path.join(uiDir, "index.html"), "<html></html>");
    const server = createApiServer(runtime, { uiDir, devUi: true, port: 47821 });
    const port = await listen(server);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`);
      expect(response.status).toBe(200);
      expect(response.headers.get("set-cookie")).toBeNull();
      const body = await response.text();
      expect(body).not.toContain(runtime.token);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      fs.rmSync(uiDir, { recursive: true, force: true });
      cleanup();
    }
  });

  it("rejects unexpected Host headers and foreign localhost ports", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    const port = await listen(server);
    try {
      const badHost = await requestWithHost(port, "evil.example", runtime.token);
      expect(badHost.status).toBe(403);

      const otherLocal = await fetch(`http://127.0.0.1:${port}/v1/health`, {
        headers: {
          authorization: `Bearer ${runtime.token}`,
          origin: "http://127.0.0.1:9999",
        },
      });
      expect(otherLocal.status).toBe(403);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });
});

describe("no implicit seed", () => {
  it("keeps imported v0.7 data when the UI status/today flow runs", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    const port = await listen(server);
    try {
      const exampleDir = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "../../../../data/.example",
      );
      importV07(runtime.store, exampleDir);
      const before = runtime.store.listRoles().map((role) => role.id);
      expect(before.length).toBeGreaterThan(0);

      const today = await fetch(`http://127.0.0.1:${port}/v1/today`, {
        headers: { authorization: `Bearer ${runtime.token}` },
      });
      expect(today.status).toBe(200);
      const seed = await fetch(`http://127.0.0.1:${port}/v1/seed`, {
        method: "POST",
        headers: { authorization: `Bearer ${runtime.token}` },
      });
      expect(seed.status).toBe(409);
      expect(runtime.store.listRoles().map((role) => role.id)).toEqual(before);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });
});

describe("mirror path safety", () => {
  it("refuses to write imported traversal ids outside the mirror", () => {
    const { runtime, cleanup } = tempRuntime();
    const outside = path.join(os.tmpdir(), `jsv2-escape-${Date.now()}.md`);
    try {
      runtime.store.upsertRole({
        id: "role_safe",
        company_name: "Northwind Security",
        title: "Architect",
      });
      expect(() =>
        runtime.store.upsertRole({
          id: "../../../jsv2-escape",
          company_name: "Evil",
          title: "Escape",
        }),
      ).toThrow(/Invalid/);
      writeMarkdownMirror(runtime.store, runtime.paths.mirrorDir);
      expect(fs.existsSync(outside)).toBe(false);
      const written = path.join(runtime.paths.mirrorDir, "roles", "role_safe.md");
      expect(fs.existsSync(written)).toBe(true);
    } finally {
      cleanup();
    }
  });
});

describe("local-only enforcement", () => {
  it("rejects a look-alike Anthropic host", async () => {
    const secrets = new MemorySecretStore();
    await secrets.set("provider:anthropic", "test-key");
    const registry = new ProviderRegistry(
      () => ({
        ...DEFAULT_SETTINGS,
        providers: {
          ...DEFAULT_SETTINGS.providers,
          anthropic: { enabled: true, baseUrl: "https://api.anthropic.com.evil.example" },
        },
      }),
      secrets,
    );
    await expect(registry.create("anthropic")).rejects.toThrow(/api\.anthropic\.com/);
  });

  it("refuses a remote Ollama URL in local-only mode", async () => {
    const registry = new ProviderRegistry(
      () => ({
        ...DEFAULT_SETTINGS,
        localOnly: true,
        providers: {
          ...DEFAULT_SETTINGS.providers,
          ollama: { enabled: true, baseUrl: "https://remote.example.com/v1" },
        },
      }),
      new MemorySecretStore(),
    );
    await expect(registry.create("ollama")).rejects.toThrow(/loopback/);
  });
});

describe("keychain errors", () => {
  it("returns the keychain explanation instead of a generic 500", async () => {
    const { runtime, cleanup } = tempRuntime();
    runtime.secrets = {
      backend: "os-keychain",
      get: async () => null,
      set: async () => {
        throw new Error(
          "No OS keychain is available. JobSeeker will not write API keys to a plaintext file. Set JOBSEEKER_KEY_<PROVIDER> instead.",
        );
      },
      delete: async () => undefined,
    };
    const server = createApiServer(runtime);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      const response = await fetch(`http://127.0.0.1:${address.port}/v1/settings/keys`, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${runtime.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ provider: "anthropic", apiKey: "sk-test" }),
      });
      const body = (await response.json()) as { error?: string };
      expect(response.status).toBe(503);
      expect(body.error).toMatch(/No OS keychain is available/);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });
});

describe("seed guard", () => {
  it("loads sample data only into an empty store", () => {
    const { runtime, cleanup } = tempRuntime();
    try {
      seedSample(runtime.store);
      expect(() => seedSample(runtime.store)).toThrow(/empty database/);
    } finally {
      cleanup();
    }
  });
});
