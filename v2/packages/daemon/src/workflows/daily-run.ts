import { newId } from "@jobseeker/core";
import type { JobStore } from "../db/store.js";
import { nowIso } from "../db/sqlite.js";
import type { ApprovalGate } from "../approvals/gate.js";
import { CalendarConnector } from "../connectors/calendar.js";
import { GmailConnector } from "../connectors/gmail.js";
import type { SecretStore } from "../secrets/keychain.js";
import path from "node:path";
import { withRunLock } from "./run-lock.js";
import type { ProviderRegistry } from "../providers/registry.js";
import type { SweepResult } from "../browser/sweep.js";
import {
  namesFromStore,
  consumeRedactionOnce,
  needsRedactionPreview,
  redactForProvider,
  restoreForProvider,
} from "../providers/cloud-redact.js";
import { HttpError } from "../http-error.js";
import { loadSettings, type AppSettings } from "../settings.js";
import { reviewCvFit } from "./cv-fit.js";
import { runMorningBrief } from "./morning-brief.js";

export const DAILY_STEPS = [
  "sync",
  "sweep",
  "linkedin",
  "whatsapp",
  "fit",
  "brief",
  "drafts",
] as const;
export type DailyStepId = (typeof DAILY_STEPS)[number];

export interface DailyStepRecord {
  id: DailyStepId;
  status: "ok" | "failed" | "skipped" | "needs-review";
  result: unknown;
  durationMs: number;
  error: string | null;
}

export interface DailyRunReceipt {
  steps: DailyStepRecord[];
  sent: number;
  channels: Array<{ id: string; label: string; detail: string }>;
}

export interface DailyRunDeps {
  store: JobStore;
  secrets: SecretStore;
  gate: ApprovalGate;
  registry: ProviderRegistry;
  profileDir: string;
  fetchImpl?: typeof fetch;
  sweep?: (input: {
    store: JobStore;
    settings: AppSettings;
    profileDir: string;
  }) => Promise<SweepResult>;
}

function step(
  id: DailyStepId,
  status: DailyStepRecord["status"],
  result: unknown,
  durationMs: number,
  error: string | null,
): DailyStepRecord {
  return { id, status, result, durationMs, error };
}

async function timed(id: DailyStepId, work: () => Promise<unknown>): Promise<DailyStepRecord> {
  const started = Date.now();
  try {
    const result = await work();
    return step(id, "ok", result, Date.now() - started, null);
  } catch (error) {
    if (error instanceof HttpError && error.status === 409) {
      return step(id, "needs-review", null, Date.now() - started, "Needs your review");
    }
    if (error instanceof Error && /redaction preview/i.test(error.message)) {
      return step(id, "needs-review", null, Date.now() - started, "Needs your review");
    }
    return step(
      id,
      "failed",
      null,
      Date.now() - started,
      error instanceof Error ? error.message : "Step failed",
    );
  }
}

async function syncChannels(deps: DailyRunDeps, settings: AppSettings): Promise<unknown> {
  const { readTokens } = await import("../connectors/google-session.js");
  const google = await import("../channels/google-browser.js");
  const clientId = () => settings.googleClientId;
  const results: Record<string, unknown> = {};
  for (const id of ["gmail", "calendar"] as const) {
    try {
      const tokens = settings.googleClientId.trim() ? await readTokens(deps.secrets, id) : null;
      if (tokens) {
        const connector =
          id === "gmail"
            ? new GmailConnector(deps.store, deps.secrets, clientId, deps.fetchImpl)
            : new CalendarConnector(deps.store, deps.secrets, clientId, deps.fetchImpl);
        results[id] = await connector.sync();
        continue;
      }
      const result =
        id === "gmail"
          ? await google.checkGmailBrowser({
              store: deps.store,
              profileDir: deps.profileDir,
            })
          : await google.checkCalendarBrowser({
              store: deps.store,
              profileDir: deps.profileDir,
            });
      google.rememberGoogleBrowserCheck(deps.store, result);
      results[id] =
        result.status === "ok" || result.status === "skipped"
          ? result
          : { ...result, error: result.detail };
    } catch (error) {
      results[id] = {
        error: error instanceof Error ? error.message : "Sync failed",
      };
    }
  }
  return results;
}

async function scoreRoles(deps: DailyRunDeps, settings: AppSettings): Promise<unknown> {
  const pending = deps.store
    .listRoles()
    .filter((role) => !role.fit_json && role.status !== "dismissed")
    .slice(0, 5);
  const scored: string[] = [];
  for (const role of pending) {
    await reviewCvFit(deps.store, deps.registry, settings, role.id);
    scored.push(role.id);
  }
  return { scored };
}

async function draftApprovals(deps: DailyRunDeps, settings: AppSettings): Promise<unknown> {
  const resolved = await deps.registry.resolve("draft");
  if (needsRedactionPreview(settings, resolved.provider.id)) {
    throw new Error("Review the redaction preview before the first cloud call for this provider");
  }
  consumeRedactionOnce(resolved.provider.id);
  const existing = new Set(
    deps.store
      .listApprovals()
      .filter((row) => row.status === "pending" || row.status === "edited")
      .map((row) => row.related_id),
  );
  const queued: string[] = [];
  for (const role of deps.store
    .listRoles()
    .filter((item) => item.status === "proposed")
    .slice(0, 5)) {
    if (existing.has(role.id)) continue;
    const raw = `Draft a short note for ${role.title} at ${role.company_name}. Do not send it.`;
    const redacted = redactForProvider(
      settings,
      resolved.provider.id,
      raw,
      namesFromStore(
        deps.store.getProfile().display_name,
        deps.store.listContacts(),
        deps.store.getProfile().cv_text,
      ),
    );
    const completion = await resolved.provider.complete({
      system: "Write a short application note. Never send or apply. Return plain text.",
      user: redacted.text,
      model: resolved.model,
      dataCategories: ["role", "profile"],
    });
    const restored = restoreForProvider(completion.text, redacted.map).trim();
    const body = (
      restored.startsWith("{")
        ? `Draft note for ${role.title} at ${role.company_name}. Review this before any application. Nothing has been sent.`
        : restored || raw
    ).slice(0, 4000);
    const approval = deps.gate.queue({
      kind: "apply",
      channel: "manual",
      recipient: role.company_name,
      subject: role.title,
      body,
      relatedId: role.id,
      summary: `Draft for ${role.title} at ${role.company_name}`,
    });
    queued.push(approval.id);
  }
  return { queued, sent: 0 };
}

export async function runDailyStep(deps: DailyRunDeps, id: DailyStepId): Promise<DailyStepRecord> {
  const settings = loadSettings(deps.store);
  if (id === "sync") {
    const started = Date.now();
    const result = (await syncChannels(deps, settings)) as Record<
      string,
      { error?: string; skipped?: boolean }
    >;
    const errors = Object.values(result)
      .map((item) => item.error)
      .filter((item): item is string => Boolean(item));
    const skipped = Object.values(result).every(
      (item) => item.skipped || (item as { status?: string }).status === "skipped",
    );
    return step(
      id,
      errors.length ? "failed" : skipped ? "skipped" : "ok",
      result,
      Date.now() - started,
      errors.join("; ") || null,
    );
  }
  if (id === "sweep") {
    const started = Date.now();
    try {
      const result = await (deps.sweep ?? (await import("../browser/sweep.js")).sweepBoards)({
        store: deps.store,
        settings,
        profileDir: deps.profileDir,
      });
      deps.store.setSetting(
        "lastSweep",
        JSON.stringify({
          at: new Date().toISOString(),
          stored: result.stored,
          errors: result.errors,
        }),
      );
      if (result.errors.length > 0) {
        return step(
          id,
          "failed",
          result,
          Date.now() - started,
          `${result.errors.length} pages failed`,
        );
      }
      return step(id, "ok", result, Date.now() - started, null);
    } catch (error) {
      return step(
        id,
        "failed",
        null,
        Date.now() - started,
        error instanceof Error ? error.message : "Sweep failed",
      );
    }
  }
  if (id === "linkedin" || id === "whatsapp") {
    const started = Date.now();
    try {
      const channels = await import("../channels/check.js");
      const result =
        id === "linkedin"
          ? await channels.checkLinkedInMessages({
              store: deps.store,
              profileDir: deps.profileDir,
            })
          : await channels.checkWhatsAppDigest({
              store: deps.store,
              settings,
              profileDir: deps.profileDir,
            });
      channels.rememberChannelCheck(deps.store, result);
      const status =
        result.status === "ok" ? "ok" : result.status === "skipped" ? "skipped" : "failed";
      return step(
        id,
        status,
        result,
        Date.now() - started,
        status === "failed" ? result.detail : null,
      );
    } catch (error) {
      return step(
        id,
        "failed",
        null,
        Date.now() - started,
        error instanceof Error ? error.message : "Channel check failed",
      );
    }
  }
  if (id === "fit") return timed(id, () => scoreRoles(deps, settings));
  if (id === "brief") {
    return timed(id, () =>
      runMorningBrief(deps.store, deps.registry, settings, { recordRun: false }),
    );
  }
  return timed(id, () => draftApprovals(deps, settings));
}

function dailyReceipt(steps: DailyStepRecord[]): DailyRunReceipt {
  const sync = steps.find((item) => item.id === "sync")?.result as
    Record<string, { error?: string }> | undefined;
  return {
    steps,
    sent: 0,
    channels: ["gmail", "calendar"].map((id) => ({
      id,
      label: id === "gmail" ? "Gmail" : "Calendar",
      detail:
        sync?.[id]?.error ??
        (sync?.[id] && "skipped" in (sync[id] ?? {}) ? "Not set up" : "Synced"),
    })),
  };
}

export async function runDaily(deps: DailyRunDeps): Promise<DailyRunReceipt> {
  return withRunLock(path.dirname(deps.profileDir), () => runDailyUnlocked(deps));
}

async function runDailyUnlocked(deps: DailyRunDeps): Promise<DailyRunReceipt> {
  const runId = newId("run");
  deps.store.insertRun({
    id: runId,
    started_at: nowIso(),
    finished_at: null,
    status: "running",
    receipt_json: null,
  });
  const steps: DailyStepRecord[] = [];
  for (const id of DAILY_STEPS) {
    const next = await runDailyStep(deps, id);
    steps.push(next);
    if (next.status === "needs-review") {
      for (const later of DAILY_STEPS.slice(DAILY_STEPS.indexOf(id) + 1)) {
        steps.push(step(later, "skipped", null, 0, "Waiting for redaction review"));
      }
      break;
    }
  }
  const receipt = dailyReceipt(steps);
  const needsReview = steps.some((item) => item.status === "needs-review");
  const failed = steps.some((item) => item.status === "failed");
  deps.store.updateRun(runId, {
    finished_at: nowIso(),
    status: needsReview ? "needs-review" : failed ? "partial" : "ok",
    receipt_json: JSON.stringify(receipt),
  });
  deps.store.setSetting("lastDailyRun", JSON.stringify(receipt));
  return receipt;
}

export async function retryDailyStep(
  deps: DailyRunDeps,
  id: DailyStepId,
): Promise<DailyRunReceipt> {
  return withRunLock(path.dirname(deps.profileDir), () => retryDailyStepUnlocked(deps, id));
}

async function retryDailyStepUnlocked(
  deps: DailyRunDeps,
  id: DailyStepId,
): Promise<DailyRunReceipt> {
  const raw = deps.store.getSetting("lastDailyRun");
  const previous = raw
    ? (JSON.parse(raw) as DailyRunReceipt)
    : { steps: [], sent: 0, channels: [] };
  const next = await runDailyStep(deps, id);
  const steps = DAILY_STEPS.map(
    (stepId) => previous.steps.find((item) => item.id === stepId) ?? next,
  ).map((item) => (item.id === id ? next : item));
  const receipt = dailyReceipt(steps);
  deps.store.setSetting("lastDailyRun", JSON.stringify(receipt));
  return receipt;
}

export async function continueDailyRun(deps: DailyRunDeps): Promise<DailyRunReceipt> {
  return withRunLock(path.dirname(deps.profileDir), async () => {
    const raw = deps.store.getSetting("lastDailyRun");
    const previous = raw
      ? (JSON.parse(raw) as DailyRunReceipt)
      : { steps: [], sent: 0, channels: [] };
    const paused = previous.steps.findIndex((item) => item.status === "needs-review");
    if (paused < 0) return previous;
    const steps = previous.steps.slice(0, paused);
    for (const id of DAILY_STEPS.slice(paused)) {
      const next = await runDailyStep(deps, id);
      steps.push(next);
      if (next.status === "needs-review") {
        for (const later of DAILY_STEPS.slice(DAILY_STEPS.indexOf(id) + 1)) {
          steps.push(step(later, "skipped", null, 0, "Waiting for redaction review"));
        }
        break;
      }
    }
    const receipt = dailyReceipt(steps);
    deps.store.setSetting("lastDailyRun", JSON.stringify(receipt));
    const latest = deps.store.latestRun();
    if (latest) {
      const needsReview = steps.some((item) => item.status === "needs-review");
      const failed = steps.some((item) => item.status === "failed");
      deps.store.updateRun(latest.id, {
        finished_at: nowIso(),
        status: needsReview ? "needs-review" : failed ? "partial" : "ok",
        receipt_json: JSON.stringify(receipt),
      });
    }
    return receipt;
  });
}
