import type { Runtime } from "../runtime.js";
import { loadSettings } from "../settings.js";
import { runDaily } from "./daily-run.js";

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

export function startDailySchedule(runtime: Runtime): NodeJS.Timeout {
  const timer = setInterval(() => {
    const settings = loadSettings(runtime.store);
    if (!settings.dailyRunAt) return;
    if (zonedHm(settings.timezone) !== settings.dailyRunAt) return;
    const today = zonedDay(settings.timezone);
    if (runtime.store.getSetting("lastScheduledRun") === today) return;
    runtime.store.setSetting("lastScheduledRun", today);
    void runDaily({
      store: runtime.store,
      secrets: runtime.secrets,
      gate: runtime.gate,
      registry: runtime.registry,
      profileDir: runtime.paths.browserProfileDir,
    }).then(() => runtime.mirror());
  }, 30_000);
  timer.unref();
  return timer;
}
