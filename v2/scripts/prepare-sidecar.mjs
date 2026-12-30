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
  ],
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});

console.log(`sidecar ${sidecar}`);
console.log(`daemon bundle ${path.join(resources, "daemon.mjs")}`);
