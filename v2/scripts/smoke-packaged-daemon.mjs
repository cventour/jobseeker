import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function findInstalled() {
  const roots = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "JobSeeker"),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "JobSeeker"),
    "C:\\Program Files\\JobSeeker",
  ].filter(Boolean);
  for (const root of roots) {
    const sidecar = path.join(root, "jobseeker-daemon.exe");
    const daemon = [path.join(root, "daemon.mjs"), path.join(root, "resources", "daemon.mjs")].find(
      (candidate) => fs.existsSync(candidate),
    );
    if (fs.existsSync(sidecar) && daemon) return { sidecar, daemon };
  }
  return null;
}

const installed = process.argv.includes("--installed") ? findInstalled() : null;
const sidecar = arg("--sidecar") ?? installed?.sidecar;
const daemon = arg("--daemon") ?? installed?.daemon;
if (!sidecar || !daemon || !fs.existsSync(sidecar) || !fs.existsSync(daemon)) {
  throw new Error("Packaged sidecar or daemon.mjs was not found");
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), "jobseeker-smoke-"));
const port = arg("--port") ?? "47991";
const child = spawn(sidecar, [daemon, "daemon", "--home", home, "--port", port], {
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, JOBSEEKER_V2_HOME: home, JOBSEEKER_V2_MEMORY_SECRETS: "1" },
});

let output = "";
child.stdout.on("data", (chunk) => {
  output += chunk;
});
child.stderr.on("data", (chunk) => {
  output += chunk;
});

async function waitForHealth() {
  const tokenFile = path.join(home, "daemon.token");
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Packaged daemon exited before health check:\n${output}`);
    }
    if (fs.existsSync(tokenFile)) {
      const token = fs.readFileSync(tokenFile, "utf8").trim();
      try {
        const health = await fetch(`http://127.0.0.1:${port}/v1/health`, {
          headers: { authorization: `Bearer ${token}` },
        });
        if (health.ok) return token;
      } catch {
        // Daemon is still starting.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Packaged daemon did not become healthy:\n${output}`);
}

try {
  const token = await waitForHealth();
  const settings = await fetch(`http://127.0.0.1:${port}/v1/settings`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!settings.ok) throw new Error(`GET /v1/settings failed (${settings.status})`);
  const body = await settings.json();
  if (!body.settings) throw new Error("GET /v1/settings returned no settings");
  console.log("packaged daemon smoke passed");
} finally {
  child.kill("SIGTERM");
  await new Promise((resolve) => child.once("exit", resolve));
  fs.rmSync(home, { recursive: true, force: true });
}
