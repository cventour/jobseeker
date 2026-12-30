#!/usr/bin/env node
import path from "node:path";
import { createRuntime } from "./runtime.js";
import { startApi, DEFAULT_PORT } from "./api/server.js";
import { importV07 } from "./import/v07.js";
import { seedSample } from "./seed/sample.js";
import { roleView, todayView } from "./views.js";
import { reviewCvFit } from "./workflows/cv-fit.js";
import { runMorningBrief } from "./workflows/morning-brief.js";
import { retryDailyStep, runDaily, type DailyStepId } from "./workflows/daily-run.js";
import { loadSettings } from "./settings.js";
import { logLine } from "./log.js";
import { daemonJson, findRunningDaemon } from "./daemon-client.js";

function sweepOriginated(error: unknown): boolean {
  const text = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
  return /playwright|sweep|browser|about:blank|net::|NS_ERROR|ERR_/i.test(text);
}

function installSweepErrorGuards(): void {
  process.on("unhandledRejection", (reason) => {
    logLine("unhandled rejection", {
      message: reason instanceof Error ? reason.message : String(reason),
    });
    if (!sweepOriginated(reason)) {
      process.exitCode = 1;
    }
  });
  process.on("uncaughtException", (error) => {
    logLine("uncaught exception", { message: error.message });
    if (!sweepOriginated(error)) {
      process.exit(1);
    }
  });
}

function watchParentProcess(): void {
  const parent = Number(process.env.JOBSEEKER_PARENT_PID);
  if (!Number.isInteger(parent) || parent <= 0) return;
  const timer = setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EPERM") return;
      clearInterval(timer);
      process.kill(process.pid, "SIGTERM");
    }
  }, 500);
  timer.unref();
}

function arg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0) return process.argv[idx + 1];
  return undefined;
}

function positionals(): string[] {
  const args = process.argv.slice(3);
  const out: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--home" || args[i] === "--port" || args[i] === "--ui") {
      i += 1;
      continue;
    }
    if (args[i]?.startsWith("--")) continue;
    out.push(args[i]!);
  }
  return out;
}

function approvalsView(store: { listApprovals: () => Array<{ status: string }> }) {
  const approvals = store.listApprovals();
  return {
    pending: approvals.filter((row) => row.status === "pending" || row.status === "edited"),
    recent: approvals.filter((row) => row.status !== "pending" && row.status !== "edited"),
  };
}

function statusView(runtime: {
  store: { counts: () => Record<string, number> };
  paths: { home: string };
  secrets: { backend: string };
}) {
  const counts = runtime.store.counts();
  return {
    ok: true,
    counts,
    empty: Object.values(counts).every((count) => count === 0),
    home: runtime.paths.home,
    secretsBackend: runtime.secrets.backend,
  };
}

async function main(): Promise<void> {
  const cmd = process.argv[2] ?? "help";
  const home = arg("--home") ?? process.env.JOBSEEKER_V2_HOME;

  if (cmd === "daemon") {
    const runtime = createRuntime(home, {
      memorySecrets: process.env.JOBSEEKER_V2_MEMORY_SECRETS === "1",
    });
    const uiDir = arg("--ui") ?? process.env.JOBSEEKER_V2_UI;
    const devUi = process.argv.includes("--dev-ui") || process.env.JOBSEEKER_V2_DEV_UI === "1";
    watchParentProcess();
    installSweepErrorGuards();
    await startApi(runtime, {
      port: Number(arg("--port") ?? process.env.JOBSEEKER_V2_PORT ?? DEFAULT_PORT),
      uiDir: devUi ? uiDir : undefined,
      devUi,
    });
    return;
  }

  const daemon = await findRunningDaemon(home);
  const runtime = daemon
    ? null
    : createRuntime(home, {
        memorySecrets: process.env.JOBSEEKER_V2_MEMORY_SECRETS === "1",
      });

  try {
    if (cmd === "seed") {
      if (daemon) {
        console.log(
          JSON.stringify(await daemonJson(daemon, "/v1/seed", { method: "POST" }), null, 2),
        );
      } else {
        seedSample(runtime!.store);
        runtime!.mirror();
        console.log(JSON.stringify({ ok: true, counts: runtime!.store.counts() }, null, 2));
      }
      return;
    }
    if (cmd === "import-v07") {
      const dir = process.argv[3];
      if (!dir) throw new Error("Usage: jobseeker import-v07 <data-dir>");
      if (daemon) {
        console.log(
          JSON.stringify(
            await daemonJson(daemon, "/v1/import/v07", {
              method: "POST",
              body: JSON.stringify({ path: path.resolve(dir) }),
            }),
            null,
            2,
          ),
        );
      } else {
        const report = importV07(runtime!.store, path.resolve(dir));
        runtime!.mirror();
        console.log(JSON.stringify(report, null, 2));
      }
      return;
    }
    if (cmd === "today") {
      console.log(
        JSON.stringify(
          daemon ? await daemonJson(daemon, "/v1/today") : todayView(runtime!.store),
          null,
          2,
        ),
      );
      return;
    }
    if (cmd === "roles") {
      console.log(
        JSON.stringify(
          daemon ? await daemonJson(daemon, "/v1/roles") : runtime!.store.listRoles(),
          null,
          2,
        ),
      );
      return;
    }
    if (cmd === "role") {
      const id = positionals()[0] ?? process.argv[3];
      if (!id) throw new Error("Usage: jobseeker role <id>");
      console.log(
        JSON.stringify(
          daemon ? await daemonJson(daemon, `/v1/roles/${id}`) : roleView(runtime!.store, id),
          null,
          2,
        ),
      );
      return;
    }
    if (cmd === "review") {
      const id = process.argv[3];
      if (!id) throw new Error("Usage: jobseeker review <id>");
      if (daemon) {
        console.log(
          JSON.stringify(
            await daemonJson(daemon, `/v1/roles/${id}/review`, { method: "POST" }),
            null,
            2,
          ),
        );
      } else {
        const result = await reviewCvFit(
          runtime!.store,
          runtime!.registry,
          loadSettings(runtime!.store),
          id,
        );
        runtime!.mirror();
        console.log(JSON.stringify(result, null, 2));
      }
      return;
    }
    if (cmd === "run") {
      const retry = arg("--retry");
      if (daemon) {
        const pathName = retry ? "/v1/run/retry" : "/v1/run";
        console.log(
          JSON.stringify(
            await daemonJson(daemon, pathName, {
              method: "POST",
              body: retry ? JSON.stringify({ step: retry }) : undefined,
            }),
            null,
            2,
          ),
        );
      } else if (retry) {
        const receipt = await retryDailyStep(
          {
            store: runtime!.store,
            secrets: runtime!.secrets,
            gate: runtime!.gate,
            registry: runtime!.registry,
            profileDir: runtime!.paths.browserProfileDir,
          },
          retry as DailyStepId,
        );
        runtime!.mirror();
        console.log(JSON.stringify(receipt, null, 2));
      } else {
        const receipt = await runDaily({
          store: runtime!.store,
          secrets: runtime!.secrets,
          gate: runtime!.gate,
          registry: runtime!.registry,
          profileDir: runtime!.paths.browserProfileDir,
        });
        runtime!.mirror();
        console.log(JSON.stringify(receipt, null, 2));
      }
      return;
    }
    if (cmd === "browser") {
      const { appPaths, resolveHome } = await import("./paths.js");
      const { openBrowserProfile } = await import("./browser/sweep.js");
      const context = await openBrowserProfile(appPaths(resolveHome(home)).browserProfileDir, true);
      console.log("Sign in to job boards in this browser window, then close it.");
      await new Promise<void>((resolve) => context.on("close", () => resolve()));
      return;
    }
    if (cmd === "brief") {
      if (daemon) {
        console.log(
          JSON.stringify(await daemonJson(daemon, "/v1/run", { method: "POST" }), null, 2),
        );
      } else {
        const result = await runMorningBrief(
          runtime!.store,
          runtime!.registry,
          loadSettings(runtime!.store),
        );
        runtime!.mirror();
        console.log(JSON.stringify(result, null, 2));
      }
      return;
    }
    if (cmd === "approvals") {
      console.log(
        JSON.stringify(
          daemon ? await daemonJson(daemon, "/v1/approvals") : approvalsView(runtime!.store),
          null,
          2,
        ),
      );
      return;
    }
    if (cmd === "approve") {
      const id = process.argv[3];
      if (!id) throw new Error("Usage: jobseeker approve <id>");
      if (daemon) {
        console.log(
          JSON.stringify(
            await daemonJson(daemon, `/v1/approvals/${id}/approve`, { method: "POST" }),
            null,
            2,
          ),
        );
      } else {
        console.log(JSON.stringify(runtime!.gate.approve(id), null, 2));
        runtime!.mirror();
      }
      return;
    }
    if (cmd === "search") {
      const q = positionals().join(" ");
      console.log(
        JSON.stringify(
          daemon
            ? await daemonJson(daemon, `/v1/search?q=${encodeURIComponent(q)}`)
            : runtime!.store.search(q),
          null,
          2,
        ),
      );
      return;
    }
    if (cmd === "status") {
      console.log(
        JSON.stringify(
          daemon ? await daemonJson(daemon, "/v1/status") : statusView(runtime!),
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
  jobseeker run [--retry sync|sweep|fit|brief|drafts]
  jobseeker browser
  jobseeker brief
  jobseeker approvals
  jobseeker approve <id>
  jobseeker search <query>
  jobseeker status
`);
  } finally {
    runtime?.store.close();
  }
}

main().catch((error) => {
  logLine(error instanceof Error ? error.message : "CLI failed");
  process.exitCode = 1;
});
