import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { evaluateMemoryGate } from "./memory-gate.mjs";

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const exe = arg("--exe");
if (!exe || !fs.existsSync(exe)) throw new Error("Pass --exe with the desktop binary");

const home = fs.mkdtempSync(path.join(os.tmpdir(), "jobseeker-memory-"));
const marker = path.join(home, "startup-ready");
const child = spawn(exe, [], {
  stdio: "ignore",
  env: { ...process.env, JOBSEEKER_V2_HOME: home, JOBSEEKER_MEASURE_STARTUP: "1" },
  windowsHide: true,
});
if (!child.pid) throw new Error("Desktop process did not start");

const deadline = Date.now() + 45000;
while (Date.now() < deadline && !fs.existsSync(marker)) {
  await new Promise((resolve) => setTimeout(resolve, 50));
}
if (!fs.existsSync(marker)) {
  child.kill();
  throw new Error("Desktop UI did not become ready within 45s");
}

function sampleWindows(rootPid) {
  const script = `
$root = ${rootPid}
$procs = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, WorkingSetSize, PrivatePageCount
$ids = New-Object 'System.Collections.Generic.HashSet[int]'
[void]$ids.Add([int]$root)
$changed = $true
while ($changed) {
  $changed = $false
  foreach ($proc in $procs) {
    if ($ids.Contains([int]$proc.ParentProcessId) -and -not $ids.Contains([int]$proc.ProcessId)) {
      [void]$ids.Add([int]$proc.ProcessId)
      $changed = $true
    }
  }
}
$shell = 0L; $daemon = 0L; $webview = 0L; $other = 0L
$shellPrivate = 0L; $daemonPrivate = 0L; $webviewPrivate = 0L; $otherPrivate = 0L
foreach ($proc in $procs) {
  if (-not $ids.Contains([int]$proc.ProcessId)) { continue }
  $bytes = [int64]$proc.WorkingSetSize
  $private = [int64]$proc.PrivatePageCount
  $name = [string]$proc.Name
  if ($name -match 'daemon') { $daemon += $bytes; $daemonPrivate += $private }
  elseif ($name -match 'msedgewebview2') { $webview += $bytes; $webviewPrivate += $private }
  elseif ($name -match '^jobseeker\\.exe$') { $shell += $bytes; $shellPrivate += $private }
  else { $other += $bytes; $otherPrivate += $private }
}
[pscustomobject]@{
  shellMb = [math]::Round($shell / 1MB, 1)
  daemonMb = [math]::Round($daemon / 1MB, 1)
  webviewMb = [math]::Round($webview / 1MB, 1)
  otherMb = [math]::Round($other / 1MB, 1)
  totalMb = [math]::Round(($shell + $daemon + $webview + $other) / 1MB, 1)
  shellPrivateMb = [math]::Round($shellPrivate / 1MB, 1)
  daemonPrivateMb = [math]::Round($daemonPrivate / 1MB, 1)
  webviewPrivateMb = [math]::Round($webviewPrivate / 1MB, 1)
  otherPrivateMb = [math]::Round($otherPrivate / 1MB, 1)
  totalPrivateMb = [math]::Round(($shellPrivate + $daemonPrivate + $webviewPrivate + $otherPrivate) / 1MB, 1)
} | ConvertTo-Json -Compress
`;
  const out = execFileSync("powershell.exe", ["-NoProfile", "-Command", script], {
    encoding: "utf8",
  });
  return JSON.parse(out.trim());
}

function sampleLinux(rootPid) {
  const rows = [];
  const walk = (pid) => {
    rows.push(pid);
    const children = fs
      .readdirSync("/proc")
      .filter((name) => /^\d+$/.test(name))
      .map(Number)
      .filter((childPid) => {
        try {
          const stat = fs.readFileSync(`/proc/${childPid}/stat`, "utf8");
          const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
          return ppid === pid;
        } catch {
          return false;
        }
      });
    for (const childPid of children) walk(childPid);
  };
  walk(rootPid);
  let shell = 0;
  let daemon = 0;
  let webview = 0;
  let other = 0;
  for (const pid of rows) {
    let rss = 0;
    let name = "";
    try {
      const status = fs.readFileSync(`/proc/${pid}/status`, "utf8");
      name = status.match(/^Name:\s+(\S+)/m)?.[1] ?? "";
      rss = Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1] ?? 0) * 1024;
    } catch {
      continue;
    }
    if (/daemon|node/i.test(name)) daemon += rss;
    else if (/webkit|web/i.test(name)) webview += rss;
    else if (/jobseeker/i.test(name)) shell += rss;
    else other += rss;
  }
  const mb = (bytes) => Math.round((bytes / 1024 / 1024) * 10) / 10;
  return {
    shellMb: mb(shell),
    daemonMb: mb(daemon),
    webviewMb: mb(webview),
    otherMb: mb(other),
    totalMb: mb(shell + daemon + webview + other),
    totalPrivateMb: mb(shell + daemon + webview + other),
  };
}

const samples = [];
let waited = 0;
for (const atMs of [5000, 10000, 15000, 20000, 30000, 45000, 60000]) {
  await new Promise((resolve) => setTimeout(resolve, atMs - waited));
  waited = atMs;
  if (child.exitCode != null) {
    throw new Error(`Desktop process exited before the ${atMs / 1000}s memory sample`);
  }
  const split = process.platform === "win32" ? sampleWindows(child.pid) : sampleLinux(child.pid);
  samples.push({ atMs, ...split });
  console.log(
    `idle ${atMs / 1000}s: shell ${split.shellMb} MB, daemon ${split.daemonMb} MB, webview ${split.webviewMb} MB, other ${split.otherMb} MB, working set ${split.totalMb} MB, private ${split.totalPrivateMb ?? "n/a"} MB`,
  );
}
child.kill();
const peak = samples.reduce((best, sample) => (sample.totalMb > best.totalMb ? sample : best));
const peakPrivate = samples.reduce((best, sample) =>
  (sample.totalPrivateMb ?? 0) > (best.totalPrivateMb ?? 0) ? sample : best,
);
console.log(
  JSON.stringify({
    samples,
    peakMb: peak.totalMb,
    peakAtMs: peak.atMs,
    peakPrivateMb: peakPrivate.totalPrivateMb ?? null,
    peakPrivateAtMs: peakPrivate.atMs,
  }),
);
const gate = evaluateMemoryGate(samples);
if (!gate.ok) {
  throw new Error(gate.reason);
}
