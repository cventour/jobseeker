import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { sweepBoards } from "../src/browser/sweep.js";
import { applySettingsPatch } from "../src/settings.js";
import { tempRuntime } from "./helpers.js";

const daemonEntry = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/cli.ts");

async function sweepUrl(url: string) {
  const { runtime, cleanup } = tempRuntime();
  try {
    return await sweepBoards({
      store: runtime.store,
      settings: applySettingsPatch(runtime.store, {}),
      profileDir: runtime.paths.browserProfileDir,
      urls: [url],
      policy: { allowPrivateHosts: true },
      paceMs: 0,
    });
  } finally {
    cleanup();
  }
}

describe("sweep failures stay inside the run", () => {
  it("records an unreachable host without throwing", { timeout: 30000 }, async () => {
    const server = http.createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const port = address.port;
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    const result = await sweepUrl(`http://127.0.0.1:${port}/careers`);
    expect(result.roles).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("records a DNS failure without throwing", { timeout: 30000 }, async () => {
    const result = await sweepUrl("https://jobseeker-missing.invalid/careers");
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("records a TLS error without throwing", { timeout: 30000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "js-tls-"));
    const key = path.join(dir, "key.pem");
    const cert = path.join(dir, "cert.pem");
    execFileSync("openssl", [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-keyout",
      key,
      "-out",
      cert,
      "-days",
      "1",
      "-nodes",
      "-subj",
      "/CN=127.0.0.1",
    ]);
    const server = https.createServer(
      { key: fs.readFileSync(key), cert: fs.readFileSync(cert) },
      (_req, res) => {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<html><body><h1>Hidden</h1></body></html>");
      },
    );
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      const result = await sweepUrl(`https://127.0.0.1:${address.port}/careers`);
      expect(result.roles).toHaveLength(0);
      expect(result.errors.length).toBeGreaterThan(0);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("records a timeout without throwing", { timeout: 30000 }, async () => {
    const server = http.createServer(() => undefined);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      const result = await sweepUrl(`http://127.0.0.1:${address.port}/careers`);
      expect(result.errors.some((item) => /timeout|Timeout|Could not read/i.test(item.error))).toBe(
        true,
      );
    } finally {
      server.close();
    }
  });
});

describe("daemon survives a failed sweep", () => {
  it("stays up and records the sweep error", { timeout: 60000 }, async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "js-daemon-"));
    const port = 47941;
    const dead = http.createServer();
    await new Promise<void>((resolve) => dead.listen(0, "127.0.0.1", resolve));
    const deadAddress = dead.address();
    if (!deadAddress || typeof deadAddress === "string") throw new Error("no port");
    const careers = `http://127.0.0.1:${deadAddress.port}/careers`;
    await new Promise<void>((resolve, reject) =>
      dead.close((error) => (error ? reject(error) : resolve())),
    );
    const child: ChildProcess = spawn(
      process.execPath,
      ["--import", "tsx", daemonEntry, "daemon", "--home", home, "--port", String(port)],
      {
        env: {
          ...process.env,
          JOBSEEKER_V2_HOME: home,
          JOBSEEKER_V2_MEMORY_SECRETS: "1",
          JOBSEEKER_V2_TEST_ALLOW_PRIVATE_SWEEP: "1",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let output = "";
    child.stdout?.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr?.on("data", (chunk) => {
      output += chunk;
    });
    try {
      const token = await waitForToken(home, child, () => output);
      const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };
      const ready = await fetch(`http://127.0.0.1:${port}/v1/health`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(ready.ok).toBe(true);
      const saved = await fetch(`http://127.0.0.1:${port}/v1/settings`, {
        method: "PUT",
        headers: auth,
        body: JSON.stringify({ careersUrls: [careers] }),
      });
      expect(saved.status, await saved.text()).toBe(200);
      const run = await fetch(`http://127.0.0.1:${port}/v1/run`, { method: "POST", headers: auth });
      expect(run.ok).toBe(true);
      const receipt = (await run.json()) as {
        steps: Array<{ id: string; result?: { errors?: Array<{ error: string }> } }>;
      };
      const sweep = receipt.steps.find((step) => step.id === "sweep");
      expect(sweep?.result?.errors?.length ?? 0).toBeGreaterThan(0);
      const health = await fetch(`http://127.0.0.1:${port}/v1/health`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(health.ok).toBe(true);
      expect(child.exitCode).toBeNull();
      expect(output).not.toMatch(/unhandled rejection|uncaught exception/);
    } finally {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});

async function waitForToken(
  home: string,
  child: ChildProcess,
  output: () => string,
): Promise<string> {
  const tokenFile = path.join(home, "daemon.token");
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`daemon exited:\n${output()}`);
    if (fs.existsSync(tokenFile)) return fs.readFileSync(tokenFile, "utf8").trim();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`daemon did not start:\n${output()}`);
}
