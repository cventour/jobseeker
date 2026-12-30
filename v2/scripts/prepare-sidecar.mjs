import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const esbuild = require("esbuild");

const triple = execSync("rustc --print host-tuple", { encoding: "utf8" }).trim();
const binaries = path.join(root, "apps/desktop/src-tauri/binaries");
const resources = path.join(root, "apps/desktop/src-tauri/resources");
fs.mkdirSync(binaries, { recursive: true });
fs.mkdirSync(resources, { recursive: true });

const exe = process.platform === "win32" ? ".exe" : "";
const sidecar = path.join(binaries, `jobseeker-daemon-${triple}${exe}`);
fs.copyFileSync(process.execPath, sidecar);
fs.chmodSync(sidecar, 0o755);
if (process.platform === "win32") markWindowsGuiSubsystem(sidecar);

function markWindowsGuiSubsystem(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 64 || buf.toString("ascii", 0, 2) !== "MZ") {
    throw new Error("Sidecar is not a Windows executable");
  }
  const pe = buf.readUInt32LE(0x3c);
  if (buf.toString("ascii", pe, pe + 4) !== "PE\0\0") {
    throw new Error("Sidecar is missing a PE header");
  }
  const optional = pe + 24;
  const magic = buf.readUInt16LE(optional);
  if (magic !== 0x10b && magic !== 0x20b) {
    throw new Error("Sidecar has an unknown PE optional header");
  }
  // IMAGE_SUBSYSTEM_WINDOWS_GUI. A console-subsystem Node copy opens a window
  // whose close button kills the daemon while the desktop app stays open.
  buf.writeUInt16LE(2, optional + 68);
  fs.writeFileSync(file, buf);
}

await esbuild.build({
  entryPoints: [path.join(root, "packages/daemon/src/cli.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: path.join(resources, "daemon.mjs"),
  external: [
    "node:sqlite",
    "node:fs",
    "node:path",
    "node:os",
    "node:http",
    "node:crypto",
    "node:child_process",
    "node:url",
    "node:dns",
    "node:net",
    "node:dns/promises",
    "playwright",
    "playwright-core",
  ],
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});

function copyPackage(name) {
  const source = path.dirname(require.resolve(`${name}/package.json`));
  const destination = path.join(resources, "node_modules", name);
  fs.rmSync(destination, { recursive: true, force: true });
  fs.cpSync(source, destination, { recursive: true });
}

// Playwright stays outside the daemon bundle. Bundling it evaluates __dirname
// during startup and crashes the packaged daemon before it can listen.
copyPackage("playwright");
copyPackage("playwright-core");

console.log(`sidecar ${sidecar}`);
console.log(`daemon bundle ${path.join(resources, "daemon.mjs")}`);
