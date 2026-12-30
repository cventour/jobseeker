import type { Runtime } from "../runtime.js";
import { loadSettings } from "../settings.js";
import { runDaily } from "./daily-run.js";

const CATCH_UP_WINDOW_MS = 6 * 60 * 60 * 1000;

export function zonedHm(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${hour}:${minute}`;
}

export function zonedDay(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function minutes(hm: string): number {
  const [hour, minute] = hm.split(":").map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
}

export function missedRunDue(
  dailyRunAt: string,
  timezone: string,
  lastScheduled: string | null,
  now = new Date(),
): boolean {
  if (!dailyRunAt) return false;
  const today = zonedDay(timezone, now);
  if (lastScheduled === today) return false;
  const elapsedMin = minutes(zonedHm(timezone, now)) - minutes(dailyRunAt);
  return elapsedMin >= 0 && elapsedMin * 60_000 <= CATCH_UP_WINDOW_MS;
}

async function runScheduled(runtime: Runtime): Promise<void> {
  const settings = loadSettings(runtime.store);
  const today = zonedDay(settings.timezone);
  if (runtime.store.getSetting("lastScheduledRun") === today) return;
  runtime.store.setSetting("lastScheduledRun", today);
  try {
    await runDaily({
      store: runtime.store,
      secrets: runtime.secrets,
      gate: runtime.gate,
      registry: runtime.registry,
      profileDir: runtime.paths.browserProfileDir,
    });
    runtime.mirror();
  } catch (error) {
    if (error instanceof Error && error.message.includes("already in progress")) {
      runtime.store.setSetting("lastScheduledRun", "");
      return;
    }
    throw error;
  }
}

export function startDailySchedule(runtime: Runtime): NodeJS.Timeout {
  const settings = loadSettings(runtime.store);
  if (
    missedRunDue(
      settings.dailyRunAt,
      settings.timezone,
      runtime.store.getSetting("lastScheduledRun") ?? null,
    )
  ) {
    void runScheduled(runtime);
  }
  const timer = setInterval(() => {
    const current = loadSettings(runtime.store);
    if (!current.dailyRunAt) return;
    if (zonedHm(current.timezone) !== current.dailyRunAt) return;
    void runScheduled(runtime);
  }, 30_000);
  timer.unref();
  return timer;
}
