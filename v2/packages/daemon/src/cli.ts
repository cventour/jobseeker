#!/usr/bin/env node
import path from "node:path";
import { createRuntime } from "./runtime.js";
import { startApi, DEFAULT_PORT } from "./api/server.js";
import { importV07 } from "./import/v07.js";
import { seedSample } from "./seed/sample.js";
import { todayView } from "./views.js";
import { reviewCvFit } from "./workflows/cv-fit.js";
import { runMorningBrief } from "./workflows/morning-brief.js";
import { loadSettings } from "./settings.js";
import { logLine } from "./log.js";

function arg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0) return process.argv[idx + 1];
  return undefined;
}

async function main(): Promise<void> {
  const cmd = process.argv[2] ?? "help";
  const home = arg("--home") ?? process.env.JOBSEEKER_V2_HOME;
  const runtime = createRuntime(home, {
    memorySecrets: process.env.JOBSEEKER_V2_MEMORY_SECRETS === "1",
  });

  try {
    if (cmd === "daemon") {
      const uiDir = arg("--ui") ?? process.env.JOBSEEKER_V2_UI;
      const devUi = process.argv.includes("--dev-ui") || process.env.JOBSEEKER_V2_DEV_UI === "1";
      await startApi(runtime, {
        port: Number(arg("--port") ?? process.env.JOBSEEKER_V2_PORT ?? DEFAULT_PORT),
        uiDir: devUi ? uiDir : undefined,
        devUi,
      });
      return;
    }
    if (cmd === "seed") {
      seedSample(runtime.store);
      runtime.mirror();
      console.log(JSON.stringify({ ok: true, counts: runtime.store.counts() }, null, 2));
      return;
    }
    if (cmd === "import-v07") {
      const dir = process.argv[3];
      if (!dir) throw new Error("Usage: jobseeker import-v07 <data-dir>");
      const report = importV07(runtime.store, path.resolve(dir));
      runtime.mirror();
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    if (cmd === "today") {
      console.log(JSON.stringify(todayView(runtime.store), null, 2));
      return;
    }
    if (cmd === "roles") {
      console.log(JSON.stringify(runtime.store.listRoles(), null, 2));
      return;
    }
    if (cmd === "role") {
      const id = process.argv[3];
      if (!id) throw new Error("Usage: jobseeker role <id>");
      console.log(JSON.stringify(runtime.store.getRole(id), null, 2));
      return;
    }
    if (cmd === "review") {
      const id = process.argv[3];
      if (!id) throw new Error("Usage: jobseeker review <id>");
      const result = await reviewCvFit(
        runtime.store,
        runtime.registry,
        loadSettings(runtime.store),
        id,
      );
      runtime.mirror();
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    if (cmd === "brief") {
      const result = await runMorningBrief(
        runtime.store,
        runtime.registry,
        loadSettings(runtime.store),
      );
      runtime.mirror();
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    if (cmd === "approvals") {
      console.log(JSON.stringify(runtime.store.listApprovals(), null, 2));
      return;
    }
    if (cmd === "approve") {
      const id = process.argv[3];
      if (!id) throw new Error("Usage: jobseeker approve <id>");
      console.log(JSON.stringify(runtime.gate.approve(id), null, 2));
      runtime.mirror();
      return;
    }
    if (cmd === "search") {
      const q = process.argv.slice(3).join(" ");
      console.log(JSON.stringify(runtime.store.search(q), null, 2));
      return;
    }
    if (cmd === "status") {
      console.log(
        JSON.stringify(
          {
            home: runtime.paths.home,
            counts: runtime.store.counts(),
            tokenFile: runtime.paths.tokenFile,
          },
          null,
          2,
        ),
      );
      return;
    }
    console.log(`JobSeeker 2.0 CLI

  jobseeker daemon [--port 47821] [--home DIR] [--dev-ui] [--ui DIR]
  jobseeker seed
  jobseeker import-v07 <data-dir>
  jobseeker today
  jobseeker roles
  jobseeker role <id>
  jobseeker review <id>
  jobseeker brief
  jobseeker approvals
  jobseeker approve <id>
  jobseeker search <query>
  jobseeker status
`);
  } finally {
    if (cmd !== "daemon") runtime.store.close();
  }
}

main().catch((error) => {
  logLine(error instanceof Error ? error.message : "CLI failed");
  process.exitCode = 1;
});
