import { describe, expect, it } from "vitest";
import { createApiServer } from "../src/api/server.js";
import { loadSettings } from "../src/settings.js";
import { tempRuntime } from "./helpers.js";

async function listen(server: ReturnType<typeof createApiServer>): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return address.port;
}

describe("settings with an empty profile", () => {
  it("saves model choices when displayName is empty", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = createApiServer(runtime);
    const port = await listen(server);
    try {
      expect(runtime.store.getProfile().display_name).toBeNull();
      const current = loadSettings(runtime.store);
      const response = await fetch(`http://127.0.0.1:${port}/v1/settings`, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${runtime.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          localOnly: true,
          displayName: "",
          taskModels: current.taskModels,
        }),
      });
      expect(response.status).toBe(200);
      const saved = loadSettings(runtime.store);
      expect(saved.localOnly).toBe(true);
      expect(saved.displayName).toBe("");
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });
});
