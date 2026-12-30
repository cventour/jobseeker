import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const childEntry = path.join(path.dirname(fileURLToPath(import.meta.url)), "fatal-child.ts");

function runFatal(kind: "reject" | "throw"): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", childEntry, kind], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout?.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr?.on("data", (chunk) => {
      output += chunk;
    });
    child.on("error", reject);
    child.on("exit", (code) => resolve({ code, output }));
  });
}

describe("fatal daemon errors", () => {
  it("exits non-zero after an unhandled rejection outside the sweep", async () => {
    const result = await runFatal("reject");
    expect(result.code).toBe(1);
    expect(result.output).toContain("unhandled rejection");
    expect(result.output).toContain("outside sweep");
    expect(result.output).toMatch(/fatal-child\.ts/);
  });

  it("exits non-zero after an uncaught exception outside the sweep", async () => {
    const result = await runFatal("throw");
    expect(result.code).toBe(1);
    expect(result.output).toContain("uncaught exception");
    expect(result.output).toContain("outside sweep");
    expect(result.output).toMatch(/fatal-child\.ts/);
  });
});
