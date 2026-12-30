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

const deadline = Date.now() + 45000;
while (Date.now() < deadline && !fs.existsSync(marker)) {
  await new Promise((resolve) => setTimeout(resolve, 50));
}
const wallMs = Date.now() - started;
const reported = fs.existsSync(marker) ? Number(fs.readFileSync(marker, "utf8")) : NaN;
const readMarker = (name) => {
  const file = path.join(home, name);
  return fs.existsSync(file) ? Number(fs.readFileSync(file, "utf8")) : null;
};
const entryMs = readMarker("startup-entry-ms");
const daemonMs = readMarker("startup-daemon-ms");
const setupBeginMs = readMarker("startup-setup-begin-ms");
const setupMs = readMarker("startup-setup-ms");
const webviewMs = readMarker("startup-webview-ms");
child.kill();
if (!Number.isFinite(reported)) {
  throw new Error(`Desktop UI did not become ready within 45s (wall ${wallMs} ms)`);
}
console.log(
  JSON.stringify({
    wallMs,
    reportedMs: reported,
    entryMs,
    daemonMs,
    setupBeginMs,
    setupMs,
    webviewMs,
    home,
  }),
);
console.log(
  `process entry at ${entryMs ?? "unknown"} ms; daemon healthy at ${daemonMs ?? "unknown"} ms; setup began at ${setupBeginMs ?? "unknown"} ms; setup finished at ${setupMs ?? "unknown"} ms; webview ${webviewMs ?? "unknown"} ms; first interactive at ${reported} ms`,
);
const runnerBaselineMs = 6836;
const regressionLimitMs = runnerBaselineMs * 2;
console.log(
  `Windows runner baseline is ${runnerBaselineMs} ms; regression guard fails above ${regressionLimitMs} ms. The 3000 ms target is for a real Windows machine.`,
);
if (reported > regressionLimitMs) {
  throw new Error(
    `Cold start to the first interactive screen took ${reported} ms; regression guard is ${regressionLimitMs} ms`,
  );
}
