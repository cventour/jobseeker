import { describe, expect, it } from "vitest";
import { createApiServer } from "../src/api/server.js";
import { seedSample } from "../src/seed/sample.js";
import { tempRuntime } from "./helpers.js";

async function listen(server: ReturnType<typeof createApiServer>): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return address.port;
}

describe("API auth", () => {
  it("rejects missing or wrong tokens and accepts the install token", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    const port = await listen(server);
    try {
      seedSample(runtime.store);
      const unauth = await fetch(`http://127.0.0.1:${port}/v1/today`);
      expect(unauth.status).toBe(401);

      const wrong = await fetch(`http://127.0.0.1:${port}/v1/today`, {
        headers: { authorization: "Bearer deadbeef" },
      });
      expect(wrong.status).toBe(401);

      const ok = await fetch(`http://127.0.0.1:${port}/v1/today`, {
        headers: { authorization: `Bearer ${runtime.token}` },
      });
      expect(ok.status).toBe(200);
      const body = (await ok.json()) as { brief: { needsYou: unknown[] } };
      expect(body.brief.needsYou.length).toBe(3);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });

  it("allows the Tauri localhost origin and rejects a foreign origin", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    const port = await listen(server);
    try {
      const ok = await fetch(`http://127.0.0.1:${port}/v1/health`, {
        headers: {
          authorization: `Bearer ${runtime.token}`,
          origin: "http://tauri.localhost",
        },
      });
      expect(ok.status).toBe(200);
      expect(ok.headers.get("access-control-allow-origin")).toBe("http://tauri.localhost");

      const blocked = await fetch(`http://127.0.0.1:${port}/v1/health`, {
        headers: {
          authorization: `Bearer ${runtime.token}`,
          origin: "https://evil.example",
        },
      });
      expect(blocked.status).toBe(403);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });

  it("does not execute outbound actions through the API", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    const port = await listen(server);
    try {
      const queued = await fetch(`http://127.0.0.1:${port}/v1/outbound`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${runtime.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "send",
          channel: "gmail",
          recipient: "sarah.chen@aegis.example",
          body: "Hello",
          summary: "Send a note",
        }),
      });
      expect(queued.status).toBe(200);
      const item = (await queued.json()) as { id: string; status: string };
      expect(item.status).toBe("pending");
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });
});
