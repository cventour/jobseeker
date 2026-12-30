import crypto from "node:crypto";
import http from "node:http";
import { describe, expect, it } from "vitest";
import { startApi } from "../src/api/server.js";
import { daemonProof } from "../src/auth.js";
import { DaemonIdentityError, findRunningDaemon } from "../src/daemon-client.js";
import { tempRuntime } from "./helpers.js";

describe("daemon identity", () => {
  it("proves token possession without receiving the token", async () => {
    const { runtime, cleanup } = tempRuntime();
    const server = await startApi(runtime, { port: 0 });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      const nonce = crypto.randomBytes(16).toString("hex");
      const response = await fetch(`http://127.0.0.1:${address.port}/v1/identify?nonce=${nonce}`);
      expect(response.status).toBe(200);
      const body = (await response.json()) as { proof: string };
      expect(body.proof).toBe(daemonProof(runtime.token, nonce));
      const target = await findRunningDaemon(runtime.paths.home);
      expect(target?.token).toBe(runtime.token);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });

  it("refuses to send the token to an impostor on a stale port", async () => {
    const { runtime, home, cleanup } = tempRuntime();
    const impostor = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ proof: "00".repeat(32) }));
    });
    await new Promise<void>((resolve) => impostor.listen(0, "127.0.0.1", resolve));
    const address = impostor.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const fs = await import("node:fs");
    fs.writeFileSync(
      runtime.paths.connectionFile,
      JSON.stringify({ host: "127.0.0.1", port: address.port, pid: process.pid }),
    );
    try {
      await expect(findRunningDaemon(home)).rejects.toBeInstanceOf(DaemonIdentityError);
    } finally {
      await new Promise<void>((resolve, reject) =>
        impostor.close((err) => (err ? reject(err) : resolve())),
      );
      cleanup();
    }
  });
});
