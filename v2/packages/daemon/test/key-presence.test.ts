import { describe, expect, it } from "vitest";
import { createApiServer } from "../src/api/server.js";
import { MemorySecretStore, windowsEnumerateScript } from "../src/secrets/keychain.js";
import { tempRuntime } from "./helpers.js";

describe("key presence", () => {
  it("reports presence without returning secret values", async () => {
    const store = new MemorySecretStore();
    await store.set("provider:anthropic", "sk-secret-value");
    const present = await store.present(["provider:anthropic", "provider:openai"]);
    expect(present).toEqual({ "provider:anthropic": true, "provider:openai": false });
    expect(JSON.stringify(present)).not.toContain("sk-secret-value");
  });

  it("serves key status from presence checks", async () => {
    const { runtime, cleanup } = tempRuntime();
    let secretReads = 0;
    const original = runtime.secrets.get.bind(runtime.secrets);
    runtime.secrets.get = async (account) => {
      secretReads += 1;
      return original(account);
    };
    runtime.secrets.present = async (accounts) =>
      Object.fromEntries(accounts.map((account) => [account, account.endsWith("anthropic")]));
    const server = createApiServer(runtime);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      const response = await fetch(`http://127.0.0.1:${address.port}/v1/settings/keys`, {
        headers: { authorization: `Bearer ${runtime.token}` },
      });
      const body = (await response.json()) as { keysPresent: Record<string, boolean> };
      expect(response.status).toBe(200);
      expect(body.keysPresent.anthropic).toBe(true);
      expect(body.keysPresent.openai).toBe(false);
      expect(secretReads).toBe(0);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });

  it("refreshes a stale presence cache after the credential changes", async () => {
    const { runtime, cleanup } = tempRuntime();
    let stored = true;
    runtime.secrets.present = async (_accounts, options) => {
      if (options?.refresh) stored = false;
      return {
        "provider:anthropic": stored,
        "provider:openai": false,
        "provider:openai-compatible": false,
        "provider:lmstudio": false,
      };
    };
    const server = createApiServer(runtime);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      const cached = await fetch(`http://127.0.0.1:${address.port}/v1/settings/keys`, {
        headers: { authorization: `Bearer ${runtime.token}` },
      });
      expect(
        ((await cached.json()) as { keysPresent: { anthropic: boolean } }).keysPresent.anthropic,
      ).toBe(true);
      const refreshed = await fetch(`http://127.0.0.1:${address.port}/v1/settings/keys?refresh=1`, {
        headers: { authorization: `Bearer ${runtime.token}` },
      });
      expect(
        ((await refreshed.json()) as { keysPresent: { anthropic: boolean } }).keysPresent.anthropic,
      ).toBe(false);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });

  it("deletes a stored key and reports it absent after a refresh", async () => {
    const { runtime, cleanup } = tempRuntime();
    await runtime.secrets.set("provider:anthropic", "sk-secret-value");
    const server = createApiServer(runtime);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      const removed = await fetch(`http://127.0.0.1:${address.port}/v1/settings/keys`, {
        method: "DELETE",
        headers: {
          authorization: `Bearer ${runtime.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ provider: "anthropic" }),
      });
      expect(removed.status).toBe(200);
      expect(await runtime.secrets.get("provider:anthropic")).toBeNull();
      await runtime.secrets.set("provider:openai", "sk-other");
      const refreshed = await fetch(`http://127.0.0.1:${address.port}/v1/settings/keys?refresh=1`, {
        headers: { authorization: `Bearer ${runtime.token}` },
      });
      const body = (await refreshed.json()) as { keysPresent: Record<string, boolean> };
      expect(body.keysPresent.anthropic).toBe(false);
      expect(body.keysPresent.openai).toBe(true);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });

  it("enumerates Windows credential names without reading secret blobs", () => {
    const script = windowsEnumerateScript();
    expect(script).toContain("CredEnumerate");
    expect(script).toContain("TargetName");
    expect(script).not.toContain("CredRead");
    expect(script).not.toContain("CredentialBlob,");
  });
});
