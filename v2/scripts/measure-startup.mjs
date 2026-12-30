import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const exe = arg("--exe");
if (!exe || !fs.existsSync(exe)) throw new Error("Pass --exe with the desktop binary");

const home = fs.mkdtempSync(path.join(os.tmpdir(), "jobseeker-startup-"));
const marker = path.join(home, "startup-ready");
const started = Date.now();
const child = spawn(exe, [], {
  stdio: "ignore",
  env: { ...process.env, JOBSEEKER_V2_HOME: home, JOBSEEKER_MEASURE_STARTUP: "1" },
  windowsHide: true,
});

const deadline = Date.now() + 15000;
while (Date.now() < deadline && !fs.existsSync(marker)) {
  await new Promise((resolve) => setTimeout(resolve, 50));
}
const wallMs = Date.now() - started;
const reported = fs.existsSync(marker) ? Number(fs.readFileSync(marker, "utf8")) : NaN;
const daemonMarker = path.join(home, "startup-daemon-ms");
const daemonMs = fs.existsSync(daemonMarker) ? Number(fs.readFileSync(daemonMarker, "utf8")) : null;
child.kill();
if (!Number.isFinite(reported)) {
  throw new Error(`Desktop UI did not become ready within 15s (wall ${wallMs} ms)`);
}
console.log(JSON.stringify({ wallMs, reportedMs: reported, daemonMs, home }));
if (reported > 3000) {
  throw new Error(
    `Cold start to the first interactive screen took ${reported} ms; target is 3000 ms`,
  );
}
